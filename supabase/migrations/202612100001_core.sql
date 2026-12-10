create table public.roles (id text primary key, name text not null unique);
insert into public.roles values ('admin','Administrator'),('support','Support Staff'),('head','Department Head'),('employee','Employee / Requester');

create table public.departments (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  active boolean not null default true, created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users on delete restrict,
  full_name text not null, email text not null unique, role text not null default 'employee' references public.roles,
  department_id uuid references public.departments, active boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.ticket_categories (
  id uuid primary key default gen_random_uuid(), name text not null unique, active boolean not null default true
);
insert into public.ticket_categories(name) values ('Hardware'),('Software'),('Network and Internet'),('Account and Access'),('Printer and Peripherals'),('Email Issues'),('System Error'),('General IT Support'),('Other');
create table public.system_settings (
  id boolean primary key default true check(id), allow_reopen boolean not null default false,
  response_hours integer not null default 24 check(response_hours between 1 and 8760),
  resolution_hours integer not null default 72 check(resolution_hours between 1 and 8760),
  smart_assignment boolean not null default true
);
insert into public.system_settings default values;

create type public.ticket_status as enum ('Open','Assigned','In Progress','On Hold','Resolved','Closed');
create type public.ticket_priority as enum ('Low','Medium','High','Critical');
create sequence public.ticket_number_seq;
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default ('EXC-'||to_char(now() at time zone 'Asia/Manila','YYYY')||'-'||to_char(nextval('public.ticket_number_seq'),'FM00000')),
  subject text not null check(char_length(trim(subject)) between 1 and 160),
  description text not null check(char_length(trim(description)) between 1 and 10000),
  requester_id uuid not null references public.profiles, requester_name text not null, requester_email text not null,
  department_id uuid not null references public.departments, category_id uuid not null references public.ticket_categories,
  department_name text not null, category_name text not null, priority public.ticket_priority not null,
  status public.ticket_status not null default 'Open', assignee_id uuid references public.profiles, assignee_name text,
  response_due_at timestamptz not null, resolution_due_at timestamptz not null,
  responded_at timestamptz, resolved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.ticket_assignments (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.tickets,
  assignee_id uuid not null references public.profiles, assigned_by uuid not null references public.profiles,
  assignee_name text not null, actor_name text not null, remarks text not null default '',
  created_at timestamptz not null default now()
);
create table public.ticket_status_history (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.tickets,
  previous_status public.ticket_status, new_status public.ticket_status not null,
  changed_by uuid not null references public.profiles, actor_name text not null, remarks text not null default '',
  created_at timestamptz not null default now()
);
create table public.ticket_resolutions (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.tickets,
  resolved_by uuid not null references public.profiles, actor_name text not null,
  description text not null, actions text not null, remarks text not null default '', created_at timestamptz not null default now()
);
create table public.ticket_attachments (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.tickets,
  uploaded_by uuid not null references public.profiles, object_path text unique not null,
  filename text not null, created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), recipient_id uuid not null references public.profiles,
  ticket_id uuid not null references public.tickets, title text not null, message text not null,
  read_at timestamptz, created_at timestamptz not null default now()
);
create table public.ticket_comments (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.tickets,
  author_id uuid not null references public.profiles, actor_name text not null,
  body text not null check(char_length(trim(body)) between 1 and 10000), internal boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(), ticket_id uuid references public.tickets,
  actor_id uuid not null references public.profiles, actor_name text not null, action text not null,
  details text not null default '', internal boolean not null default false, created_at timestamptz not null default now()
);
create index tickets_requester_idx on public.tickets(requester_id,created_at desc,id);
create index tickets_department_idx on public.tickets(department_id,created_at desc,id);
create index tickets_assignee_idx on public.tickets(assignee_id,created_at desc,id);
create index tickets_created_idx on public.tickets(created_at desc,id);
create index tickets_resolution_due_idx on public.tickets(resolution_due_at) where status not in ('Resolved','Closed');
create index assignments_ticket_idx on public.ticket_assignments(ticket_id,created_at);
create index history_ticket_idx on public.ticket_status_history(ticket_id,created_at);
create index resolutions_ticket_idx on public.ticket_resolutions(ticket_id,created_at);
create index attachments_ticket_idx on public.ticket_attachments(ticket_id);
create index comments_ticket_idx on public.ticket_comments(ticket_id,created_at);
create index activity_ticket_idx on public.activity_logs(ticket_id,created_at);
create index notifications_recipient_idx on public.notifications(recipient_id,created_at desc);

create function public.provision_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(id,full_name,email) values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),new.email),new.email);
  return new;
end $$;
create trigger provision_profile after insert on auth.users for each row when (new.email is not null) execute function public.provision_profile();

create function public.touch_updated() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=now(); return new; end $$;
create trigger touch_ticket before update on public.tickets for each row execute function public.touch_updated();
create trigger touch_profile before update on public.profiles for each row execute function public.touch_updated();

create function public.current_role() returns text language sql stable security definer set search_path='' as $$
  select role from public.profiles where id=auth.uid() and active
$$;
create function public.can_read_ticket(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.tickets t join public.profiles p on p.id=auth.uid() and p.active
    where t.id=target and (p.role='admin' or (p.role='employee' and t.requester_id=p.id)
      or (p.role='support' and t.assignee_id=p.id) or (p.role='head' and t.department_id=p.department_id)))
$$;
create function public.can_read_attachment(path text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.ticket_attachments a where a.object_path=path and public.can_read_ticket(a.ticket_id))
$$;

do $$
declare table_name text;
begin
  foreach table_name in array array['roles','departments','profiles','tickets','ticket_categories','ticket_assignments','ticket_status_history','ticket_resolutions','ticket_attachments','notifications','ticket_comments','activity_logs','system_settings'] loop
    execute format('alter table public.%I enable row level security',table_name);
    execute format('revoke all on public.%I from public, anon, authenticated',table_name);
    execute format('grant select on public.%I to authenticated',table_name);
  end loop;
end $$;
grant select on public.profiles to service_role;
grant insert on public.activity_logs to service_role;
create policy roles_read on public.roles for select to authenticated using ((select public.current_role()) is not null);
create policy departments_read on public.departments for select to authenticated using ((select public.current_role()) is not null);
create policy categories_read on public.ticket_categories for select to authenticated using ((select public.current_role()) is not null);
create policy settings_read on public.system_settings for select to authenticated using ((select public.current_role()) is not null);
create policy profiles_read on public.profiles for select to authenticated using (id=(select auth.uid()) or (select public.current_role())='admin');
create policy tickets_read on public.tickets for select to authenticated using (public.can_read_ticket(id));
create policy assignments_read on public.ticket_assignments for select to authenticated using (public.can_read_ticket(ticket_id));
create policy history_read on public.ticket_status_history for select to authenticated using (public.can_read_ticket(ticket_id));
create policy resolutions_read on public.ticket_resolutions for select to authenticated using (public.can_read_ticket(ticket_id));
create policy attachments_read on public.ticket_attachments for select to authenticated using (public.can_read_ticket(ticket_id));
create policy comments_read on public.ticket_comments for select to authenticated using (
  public.can_read_ticket(ticket_id) and (not internal or (select public.current_role()) in ('admin','support','head'))
);
create policy audit_read on public.activity_logs for select to authenticated using (
  (select public.current_role())='admin' or (public.can_read_ticket(ticket_id) and (not internal or (select public.current_role()) in ('support','head')))
);
create policy notifications_read on public.notifications for select to authenticated using (
  recipient_id=(select auth.uid()) and (select public.current_role()) is not null
);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ticket-attachments','ticket-attachments',false,10485760,array['application/pdf','image/png','image/jpeg','text/plain']);
create policy upload_own_attachment on storage.objects for insert to authenticated with check (
  bucket_id='ticket-attachments' and (select public.current_role())='employee'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and array_length(storage.foldername(name),1)=1
);
create policy read_ticket_attachment on storage.objects for select to authenticated using (
  bucket_id='ticket-attachments' and (
    public.can_read_attachment(name) or (
      (storage.foldername(name))[1]=(select auth.uid())::text and (select public.current_role())='employee'
    )
  )
);
create policy remove_unlinked_upload on storage.objects for delete to authenticated using (
  bucket_id='ticket-attachments' and (storage.foldername(name))[1]=(select auth.uid())::text
  and (select public.current_role())='employee' and not public.can_read_attachment(name)
);
revoke execute on function public.provision_profile(),public.touch_updated(),
  public.current_role(),public.can_read_ticket(uuid),public.can_read_attachment(text) from public,anon,authenticated;
grant execute on function public.current_role(),public.can_read_ticket(uuid),public.can_read_attachment(text) to authenticated;
