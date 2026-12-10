-- Local fixtures only. Set demo users' passwords in Auth after loading.
do $$
declare
  d1 uuid; d2 uuid; d3 uuid; admin_id uuid; staff_one uuid; staff_two uuid; head_id uuid;
  employee_one uuid; employee_two uuid; person record; category uuid; ticket uuid;
  subjects text[]:=array['VPN disconnects during calls','Replace warehouse scanner','Install reporting software','Printer shows paper jam',
  'Reset shared mailbox access','Payroll export fails','Update reception display','Wi-Fi drops in meeting room',
  'Replace damaged laptop charger','Restore archived project files','Add access to inventory portal','Email rules stopped working',
  'Monitor flickers at the service desk','Configure conference room audio','Spreadsheet opens read-only','Slow login after update',
  'Set up new employee workstation','Inventory dashboard shows error','Recover deleted calendar invite','Update PDF reader',
  'Review shared drive permissions','Replace keyboard in training room','Reconnect barcode printer','Enable network access for new device'];
  i integer; fixture_age interval;
begin
  insert into public.departments(name) values ('Operations') returning id into d1;
  insert into public.departments(name) values ('Finance') returning id into d2;
  insert into public.departments(name) values ('Information Technology') returning id into d3;
  admin_id:=gen_random_uuid(); staff_one:=gen_random_uuid(); staff_two:=gen_random_uuid();
  head_id:=gen_random_uuid(); employee_one:=gen_random_uuid(); employee_two:=gen_random_uuid();
  for person in select * from (values
    (admin_id,'admin','Avery Santos','admin',d3),
    (staff_one,'support','Taylor Cruz','support',d3),
    (staff_two,'support2','Jordan Reyes','support',d3),
    (head_id,'head','Morgan Lim','head',d1),
    (employee_one,'employee','Sam Rivera','employee',d1),
    (employee_two,'employee2','Casey Garcia','employee',d2)
  ) as people(id,handle,full_name,role,department)
  loop
    insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,
      confirmation_token,recovery_token,email_change,email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000',person.id,'authenticated','authenticated',
      person.handle||'@exceed.example',now(),'{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name',person.full_name),now(),now(),'','','','');
    insert into auth.identities(provider_id,user_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
    values(person.id::text,person.id,jsonb_build_object('sub',person.id::text,'email',person.handle||'@exceed.example'),'email',now(),now(),now());
    update public.profiles set role=person.role,department_id=person.department,active=true where id=person.id;
  end loop;
  for i in 1..array_length(subjects,1) loop
    select id into category from public.ticket_categories order by name offset ((i-1)%9) limit 1;
    perform set_config('request.jwt.claim.sub',(case when i%3=0 then employee_two else employee_one end)::text,true);
    ticket:=public.submit_ticket(subjects[i],'Please investigate '||lower(subjects[i])||'. This is affecting routine work.',
      category,(array['Low','Medium','High','Critical']::public.ticket_priority[])[1+(i%4)]);
    if i%6<>0 then
      perform set_config('request.jwt.claim.sub',admin_id::text,true);
      perform public.assign_ticket(ticket,case when i%3=0 or i%2=0 then staff_one else staff_two end,'Allocated to support queue');
      if i%6>=2 then
        perform set_config('request.jwt.claim.sub',(case when i%3=0 or i%2=0 then staff_one else staff_two end)::text,true);
        perform public.change_ticket_status(ticket,'In Progress','Investigation started');
        if i=2 then
          perform public.add_ticket_comment(ticket,'We received the device model and are checking available replacements.',false);
          perform public.add_ticket_comment(ticket,'Confirm spare inventory with the warehouse before promising a replacement date.',true);
        end if;
        if i%6=3 then perform public.change_ticket_status(ticket,'On Hold','Waiting for confirmation'); end if;
        if i%6>=4 then
          perform public.change_ticket_status(ticket,'Resolved','Requester can resume work','Service restored and tested','Verified the issue, applied the fix, and confirmed normal operation');
        end if;
        if i%6=5 then
          perform set_config('request.jwt.claim.sub',admin_id::text,true);
          perform public.change_ticket_status(ticket,'Closed','Resolution reviewed');
        end if;
      end if;
    end if;
    fixture_age:=make_interval(days=>i*3);
    update public.ticket_assignments set created_at=now()-fixture_age+interval '1 hour' where ticket_id=ticket;
    update public.ticket_status_history set created_at=now()-fixture_age+(case new_status
      when 'Open' then interval '0 hour' when 'Assigned' then interval '1 hour' when 'In Progress' then interval '2 hours'
      when 'On Hold' then interval '3 hours' when 'Resolved' then interval '5 hours' else interval '6 hours' end) where ticket_id=ticket;
    update public.ticket_resolutions set created_at=now()-fixture_age+interval '5 hours' where ticket_id=ticket;
    update public.ticket_comments set created_at=now()-fixture_age+interval '3 hours' where ticket_id=ticket;
    update public.notifications set created_at=now()-fixture_age where ticket_id=ticket;
    update public.activity_logs set created_at=now()-fixture_age where ticket_id=ticket;
    update public.tickets set created_at=now()-fixture_age,response_due_at=response_due_at-fixture_age,
      resolution_due_at=resolution_due_at-fixture_age,
      responded_at=responded_at-fixture_age+interval '2 hours',resolved_at=resolved_at-fixture_age+interval '5 hours' where id=ticket;
  end loop;
  perform public.enqueue_sla_alerts();
end $$;
