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
  for (const file of (await readdir('supabase/migrations')).sort()) {
    await db.exec(await readFile('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec(await readFile('supabase/seed.sql', 'utf8'))
  const all = async (sql, params) => (await db.query(sql, params)).rows
  assert.equal((await all("select has_table_privilege('service_role','profiles','select') and has_table_privilege('service_role','activity_logs','insert') as allowed"))[0].allowed, true)
  const count = async table => Number((await all('select count(*) as n from ' + table))[0].n)
  const profiles = await all('select id,email from public.profiles')
  const ids = Object.fromEntries(profiles.map(user => [user.email.split('@')[0], user.id]))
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
  assert.equal(await count('ticket_resolutions'), 8)
  assert.equal((await all('select distinct status from tickets')).length, 6)
  await assert.rejects(all('select manage_profile($1,$2,$3,null,false)', [ids.admin,'Admin','employee']))
  await as('employee')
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
  await all("select change_ticket_status($1,'Open')",[ticket])
  assert.deepEqual(await all('select status,assignee_id from tickets where id=$1',[ticket]),[{status:'Open',assignee_id:null}])
  await all('select manage_profile($1,$2,$3,null,false)', [ids.employee,'Sam Rivera','employee'])
  await as('employee')
  assert.equal(await count('tickets'),0)
  assert.equal(await count('notifications'),0)
  console.log('Database checks passed: migrations, 24 seeded tickets, scoped access, mutation denial, attachments, complete lifecycle, private notes, notifications, reopening, and deactivation.')
} finally {
  await db.close()
}
