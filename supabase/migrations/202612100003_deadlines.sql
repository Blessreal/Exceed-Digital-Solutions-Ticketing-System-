create function public.next_ticket_number() returns text
language sql volatile set search_path='' as $$
  select 'EXC-'||to_char(now() at time zone 'Asia/Manila','YYYY')||'-'||
    lpad(n::text,greatest(5,length(n::text)),'0') from (select nextval('public.ticket_number_seq') n) s
$$;
alter table public.tickets alter column number set default public.next_ticket_number();
revoke execute on function public.next_ticket_number() from public,anon,authenticated;

alter table public.notifications add column sla_key text unique;

create function public.enqueue_sla_alerts() returns void
language sql security definer set search_path='' as $$
  insert into public.notifications(recipient_id,ticket_id,title,message,sla_key)
  select recipient.id,t.id,deadline.kind||' overdue',t.number||' has passed its '||lower(deadline.kind)||' deadline.',
    t.id::text||':'||recipient.id::text||':'||deadline.kind||':'||extract(epoch from deadline.due)::text
  from public.tickets t
  cross join lateral (values
    ('Response',t.response_due_at,t.responded_at is null),
    ('Resolution',t.resolution_due_at,true)
  ) deadline(kind,due,pending)
  join public.profiles recipient on recipient.active and (recipient.role='admin' or recipient.id=t.assignee_id)
  where t.status not in ('Resolved','Closed') and deadline.pending and deadline.due<now()
  on conflict(sla_key) do nothing
$$;
revoke execute on function public.enqueue_sla_alerts() from public,anon,authenticated;
grant execute on function public.enqueue_sla_alerts() to service_role;
