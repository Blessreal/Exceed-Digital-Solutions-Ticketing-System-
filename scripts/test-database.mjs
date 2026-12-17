import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, instance_id uuid, aud text, role text, email text,
      email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
      created_at timestamptz, updated_at timestamptz, confirmation_token text, recovery_token text,
      email_change text, email_change_token_new text);
    create table auth.identities(provider_id text,user_id uuid,identity_data jsonb,provider text,
      last_sign_in_at timestamptz,created_at timestamptz,updated_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as
    $$ select (string_to_array($1,'/'))[1:cardinality(string_to_array($1,'/'))-1] $$;
    grant usage on schema auth,storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;
  `)
  const availabilityMigration = '202612170006_availability_values.sql'
  for (const file of (await readdir('supabase/migrations')).sort()) {
    if (file === availabilityMigration) {
      await db.exec(await readFile('scripts/fixtures/database.sql', 'utf8'))
      await db.exec("update public.profiles set availability='dnd' where role='admin'")
    }
    await db.exec(await readFile('supabase/migrations/' + file, 'utf8'))
  }
  const all = async (sql, params) => (await db.query(sql, params)).rows
  assert.equal((await all("select has_table_privilege('service_role','profiles','select') and has_table_privilege('service_role','activity_logs','insert') as allowed"))[0].allowed, true)
  const count = async table => Number((await all('select count(*) as n from ' + table))[0].n)
  const profiles = await all('select id,email from public.profiles')
  const ids = Object.fromEntries(profiles.map(user => [user.email.split('@')[0], user.id]))
  assert.deepEqual(await all('select availability from public.profiles where id=$1',[ids.admin]),[{availability:'busy'}])
  await db.exec('begin')
  const saveAuthName = name => all(
    "update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', $2::text) where id=$1",
    [ids.admin, name],
  )
  await saveAuthName('  Updated Admin  ')
  const savedProfile = () => all('select full_name, email, role from public.profiles where id=$1', [ids.admin])
  const adminEmail = profiles.find(profile => profile.id === ids.admin).email
  assert.deepEqual(await savedProfile(), [{ full_name: 'Updated Admin', email: adminEmail, role: 'admin' }])
  await all('update public.profiles set full_name=email where id=$1', [ids.admin])
  await saveAuthName('  Updated Admin  ')
  assert.equal((await savedProfile())[0].full_name, 'Updated Admin')
  await saveAuthName(' \t ')
  assert.equal((await savedProfile())[0].full_name, 'Updated Admin')
  await db.exec('rollback')
  const as = async handle => {
    await db.exec('reset role; set role authenticated')
    await all("select set_config('request.jwt.claim.sub',$1,false)", [ids[handle]])
  }
  const category = (await all('select id from public.ticket_categories limit 1'))[0].id
  await db.exec('begin; select enqueue_sla_alerts()')
  const alertCount = (await all('select count(*) as n from notifications where sla_key is not null'))[0].n
  assert.ok(Number(alertCount) > 0)
  await db.exec('select enqueue_sla_alerts()')
  assert.equal((await all('select count(*) as n from notifications where sla_key is not null'))[0].n, alertCount)
  await db.exec('commit')
  await as('admin')
  assert.equal(await count('tickets'), 24)
  await db.exec("select manage_category(null,'AV Support',true)")
  const addedCategory = (await all("select id from ticket_categories where name='AV Support'"))[0].id
  await assert.rejects(db.exec("select manage_category(null,'AV Support',true)"), { code: '23505' })
  await all("select manage_category($1,'Meeting Room Support',false)", [addedCategory])
  assert.deepEqual(await all('select name,active from ticket_categories where id=$1',[addedCategory]), [{ name:'Meeting Room Support', active:false }])
  assert.equal(await count('ticket_resolutions'), 8)
  assert.equal((await all('select distinct status from tickets')).length, 6)
  await assert.rejects(all('select manage_profile($1,$2,$3,null,false)', [ids.admin,'Admin','employee']))
  await as('employee')
  await assert.rejects(db.exec("select manage_category(null,'Unauthorized',true)"), { code: '42501' })
  await assert.rejects(all("select submit_ticket('Inactive category','Test',$1,'High')",[addedCategory]), /active department and category/)
  assert.equal(await count('tickets'), 16)
  await assert.rejects(db.exec("update profiles set role='admin'"))
  await assert.rejects(db.exec("insert into tickets(subject) values('Bypass')"))
  await assert.rejects(all("select submit_ticket('Invalid','Test',$1,'High',$2,'invalid.txt')",[category,ids.employee2+'/invalid.txt']))
  assert.equal(await count('tickets'), 16)
  const file = ids.employee + '/fixture.txt'
  await all("insert into storage.objects values ('ticket-attachments',$1)", [file])
  const staged = ids.employee + '/staged.txt'
  await all("insert into storage.objects values ('ticket-attachments',$1)", [staged])
  assert.equal((await all("delete from storage.objects where name=$1 returning name",[staged])).length,1)
  await assert.rejects(all("insert into storage.objects values ('ticket-attachments',$1)", [ids.employee2+'/fixture.txt']))
  const ticket = (await all("select submit_ticket('Workflow test','Example',$1,'High',$2,'fixture.txt') as id",[category,file]))[0].id
  const notifications = await all('select recipient_id from notifications')
  assert.ok(notifications.every(row => row.recipient_id === ids.employee))
  await assert.rejects(all("select add_ticket_comment($1,'private',true)",[ticket]))
  await assert.rejects(all("select change_ticket_status($1,'Closed')",[ticket]))
  assert.equal(await count('storage.objects'),1)
  assert.equal((await all("delete from storage.objects where name=$1 returning name",[file])).length,0)
  await as('employee2')
  assert.equal(await count('tickets'),8)
  assert.equal(await count('storage.objects'),0)
  assert.equal((await all('select id from tickets where id=$1',[ticket])).length,0)
  await as('head')
  assert.equal(await count('tickets'),17)
  assert.ok((await all('select distinct department_name from tickets')).every(row => row.department_name === 'Operations'))
  await assert.rejects(all('select assign_ticket($1,$2)',[ticket,ids.support]))
  await as('admin')
  await all('select assign_ticket($1,$2)',[ticket,ids.support])
  await as('support2')
  assert.equal((await all('select id from tickets where id=$1',[ticket])).length,0)
  await as('support')
  await assert.rejects(all("select change_ticket_status($1,'Resolved')",[ticket]))
  await all("select change_ticket_status($1,'In Progress')",[ticket])
  await all("select add_ticket_comment($1,'Private note',true)",[ticket])
  await all("select add_ticket_comment($1,'Public reply',false)",[ticket])
  await all("select change_ticket_status($1,'Resolved','','Restored','Tested')",[ticket])
  await assert.rejects(all("select change_ticket_status($1,'Closed')",[ticket]))
  await as('admin')
  await all("select change_ticket_status($1,'Closed')",[ticket])
  await assert.rejects(all("select change_ticket_status($1,'Open')",[ticket]))
  await as('employee')
  assert.deepEqual(await all('select body from ticket_comments where ticket_id=$1',[ticket]),[{body:'Public reply'}])
  assert.ok((await all('select action from activity_logs where ticket_id=$1',[ticket])).every(row => row.action !== 'Internal note added'))
  await db.exec('select read_notifications()')
  assert.equal((await all('select id from notifications where read_at is null')).length,0)
  await as('admin')
  await db.exec('select manage_settings(true,24,72,true)')
  await assert.rejects(all("select change_ticket_status($1,'Open')",[ticket]), /cannot be reopened/)
  assert.deepEqual(await all('select status,assignee_id from tickets where id=$1',[ticket]),[{status:'Closed',assignee_id:ids.support}])
  await all('select manage_profile($1,$2,$3,null,false)', [ids.employee,'Sam Rivera','employee'])
  await as('employee')
  assert.equal(await count('tickets'),0)
  assert.equal(await count('notifications'),0)

  await db.exec('reset role')
  await all("update public.profiles set role = 'staff' where id in ($1,$2)", [ids.support,ids.support2])
  await as('admin')
  const [space] = await all("select workspace_save_space(null,'Delivery','','layers','stream',true,'full-edit',$1) as id", [[ids.support]])
  const [otherSpace] = await all("select workspace_save_space(null,'Empty Space','','layers','blue',false,'edit','{}') as id")
  await db.exec('reset role')
  const [list] = await all("insert into public.space_lists(space_id,name) values ($1,'Current') returning id", [space.id])
  const [otherList] = await all("insert into public.space_lists(space_id,name) values ($1,'Current') returning id", [otherSpace.id])
  await as('admin')
  const createWorkspaceTicket = `
    select workspace_create_ticket('Workspace test','',null,'Medium','group',$1,null,$2,
      (now() at time zone 'Asia/Manila')::date,null,array['Ops','ops']) as id
  `
  await assert.rejects(all(createWorkspaceTicket,[space.id,[]]))
  const adminPath = ids.admin + '/initial-pdf'
  await all("insert into storage.objects values ('ticket-attachments',$1)",[adminPath])
  const [workspaceTicket] = await all(`
    select workspace_create_with_files('Workspace test','',null,'Medium','group',$1,null,$2,
      (now() at time zone 'Asia/Manila')::date,null,array['Ops','ops'],$3) as id
  `,[space.id,[ids.support],JSON.stringify([{path:adminPath,name:'initial.pdf'}])])
  const target = workspaceTicket.id
  assert.deepEqual(await all('select tags,description,category_id from public.tickets where id=$1',[target]),
    [{tags:['Ops'],description:'',category_id:null}])
  await db.exec('reset role')
  await assert.rejects(all('update public.tickets set space_list_id=$1 where id=$2',[otherList.id,target]), { code: '23503' })
  await as('admin')
  await assert.rejects(all('select workspace_replace_assignees($1,$2)',[target,[]]))
  await assert.rejects(all('select workspace_replace_assignees($1,$2)',[target,[ids.support2]]))
  await all('select workspace_replace_assignees($1,$2)',[target,[ids.support]])
  await all('select workspace_replace_assignees($1,$2)',[target,[ids.support]])
  assert.equal((await all('select id from ticket_assignments where ticket_id=$1',[target])).length,1)
  await assert.rejects(all("select change_ticket_status($1,'Resolved')",[target]))
  await assert.rejects(all("select workspace_change_status($1,'On Hold',board_move=>true)",[target]))
  await all("select workspace_change_status($1,'Assigned',board_move=>true)",[target])
  await assert.rejects(all("select workspace_change_status($1,'Resolved','','Restored','Verified',true)",[target]))
  await as('support2')
  assert.equal((await all('select id from public.spaces where id in ($1,$2)',[space.id,otherSpace.id])).length,0)
  assert.equal((await all('select * from workspace_space_tickets($1)',[space.id])).length,0)
  assert.equal((await all('select id from public.tickets where id=$1',[target])).length,0)
  assert.equal((await all("select * from workspace_read_tickets($1)",[target])).length,0)
  await as('admin')
  assert.deepEqual(await all('select is_private from public.spaces where id=$1',[space.id]),[{is_private:true}])
  const updateMembership = "select workspace_save_space($1,'Delivery','','layers','stream',true,'full-edit',$2)"
  await all(updateMembership,[space.id,[ids.support,ids.support2]])
  await as('support2')
  assert.equal((await all('select id from public.spaces where id=$1',[space.id])).length,1)
  assert.equal((await all('select * from workspace_space_tickets($1)',[space.id])).length,1)
  assert.equal((await all('select id from public.tickets where id=$1',[target])).length,0)
  await as('admin')
  await all(updateMembership,[space.id,[ids.support]])
  await as('support2')
  assert.equal((await all('select id from public.spaces where id=$1',[space.id])).length,0)
  assert.equal((await all('select * from workspace_space_tickets($1)',[space.id])).length,0)
  await assert.rejects(all('select workspace_move_ticket($1,$2)',[target,list.id]))
  await as('support')
  await all("select workspace_set_availability('busy')")
  await assert.rejects(all("select workspace_set_availability('dnd')"), { code: '23514' })
  assert.deepEqual(await all('select availability from workspace_availability() where id=$1',[ids.support]),[{availability:'busy'}])
  assert.equal((await all('select * from workspace_spaces()')).length,1)
  const [projection] = await all("select x->'assignees' as owners from workspace_read_tickets($1) x",[target])
  assert.deepEqual(projection.owners.map(person => person.id),[ids.support])
  assert.equal((await all('select * from workspace_space_tickets($1)',[space.id])).length,1)
  await assert.rejects(all('select workspace_move_ticket($1,$2)',[target,otherList.id]))
  await all('select workspace_move_ticket($1,$2)',[target,list.id])
  assert.deepEqual(await all('select space_list_id from public.tickets where id=$1',[target]),[{space_list_id:list.id}])
  const reviewPath = ids.support + '/' + target + '/review-pdf'
  await assert.rejects(all("insert into storage.objects values ('ticket-attachments',$1)",[ids.support2 + '/' + target + '/forbidden']))
  await assert.rejects(all("select workspace_submit_for_review($1,'Missing file',$2)",[target,JSON.stringify([{path:reviewPath,name:'review.pdf'}])]))
  assert.deepEqual(await all('select status from public.tickets where id=$1',[target]),[{status:'Assigned'}])
  await all("insert into storage.objects values ('ticket-attachments',$1)",[reviewPath])
  await all("select workspace_submit_for_review($1,'Review these changes',$2)",[target,JSON.stringify([{path:reviewPath,name:'review.pdf'}])])
  assert.deepEqual(await all(`select h.remarks from ticket_attachments a join ticket_status_history h on h.id=a.review_history_id
    where a.object_path=$1`,[reviewPath]),[{remarks:'Review these changes'}])
  assert.equal((await all("delete from storage.objects where name=$1 returning name",[reviewPath])).length,0)
  await assert.rejects(all("select workspace_change_status($1,'On Hold','Update the evidence',board_move=>true)",[target]))
  await assert.rejects(all("select workspace_change_status($1,'Assigned')",[target]))
  await assert.rejects(all("select workspace_change_status($1,'Open')",[target]))
  await assert.rejects(all("select workspace_change_status($1,'Resolved','','Restored','Verified')",[target]))
  await as('admin')
  await assert.rejects(all("select workspace_change_status($1,'On Hold')",[target]))
  await all("select workspace_change_status($1,'On Hold','Update the evidence')",[target])
  await as('support')
  await assert.rejects(all("select workspace_change_status($1,'Resolved','','Restored','Verified',true)",[target]))
  await all("select workspace_change_status($1,'In Progress')",[target])
  await as('admin')
  await all("select workspace_change_status($1,'On Hold','Verify the revision')",[target])
  await assert.rejects(all("select workspace_change_status($1,'Resolved')",[target]))
  await all("select workspace_change_status($1,'Resolved','','Restored','Verified')",[target])
  for (const role of ['admin','support']) {
    await as(role)
    for (const status of ['Open','Assigned','In Progress','On Hold','Closed']) {
      await assert.rejects(all('select workspace_change_status($1,$2,board_move=>true)',[target,status]))
    }
  }
  await as('admin')
  assert.deepEqual(await all('select workflow_version from ticket_status_history where ticket_id=$1',[target]),
    Array.from({ length: 7 }, () => ({workflow_version:'workspace'})))
  assert.ok((await all('select 1 from ticket_status_history where ticket_id=$1 and workflow_version=$2',[ticket,'legacy'])).length)
  await db.exec('reset role')
  const attachmentPath = 'private/review.pdf'
  await all('insert into public.ticket_attachments(ticket_id,uploaded_by,object_path,filename) values ($1,$2,$3,$4)',
    [target,ids.support,attachmentPath,'review.pdf'])
  await as('support')
  assert.deepEqual(await all('select can_read_attachment($1) as allowed',[attachmentPath]),[{allowed:true}])
  await as('admin')
  await all(updateMembership,[space.id,[]])
  await as('support')
  assert.equal((await all('select id from public.tickets where id=$1',[target])).length,0)
  assert.deepEqual(await all('select can_read_attachment($1) as allowed',[attachmentPath]),[{allowed:false}])
  await as('admin')
  assert.deepEqual(await all('select availability from workspace_availability() where id=$1',[ids.support]),[{availability:'busy'}])
  await all("select workspace_space_mutation('delete',$1)",[JSON.stringify({id:otherSpace.id})])
  await assert.rejects(all("select workspace_space_mutation('delete',$1)",[JSON.stringify({id:space.id})]))
  await all("select workspace_command('delete_ticket',$1)",[JSON.stringify({p_ticket:target})])
  await all("select workspace_space_mutation('delete',$1)",[JSON.stringify({id:space.id})])
  await db.exec('reset role')
  assert.deepEqual(new Set((await all('select object_path from workspace_storage_cleanup')).map(row=>row.object_path)),
    new Set([adminPath,reviewPath,attachmentPath]))
  console.log('Database checks passed for the legacy lifecycle and hosted access, review attachments, availability, Spaces, and status operations.')
} finally {
  await db.close()
}
