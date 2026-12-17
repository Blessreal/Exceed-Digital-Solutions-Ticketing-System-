-- Additive workspace structures. Existing status values and assignment events
-- retain their original meaning. This migration performs no data backfill.
insert into public.roles (id,name) values ('staff','Staff') on conflict (id) do nothing;

alter table public.profiles
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles,
  add column archive_reason text,
  add column was_active boolean,
  add column avatar_url text,
  add column inbox_auto_archive boolean not null default false;

alter table public.departments
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles,
  add column archive_reason text,
  add column was_active boolean;

alter table public.ticket_categories
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles,
  add column archive_reason text,
  add column was_active boolean;

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60 and lower(btrim(name)) <> 'unassigned'),
  description text not null default '' check (char_length(description) <= 240),
  icon text not null default 'layers' check (icon in ('layers','briefcase','code','sparkles')),
  color text not null default 'stream' check (color in ('stream','blue','violet','green','amber')),
  is_private boolean not null default true,
  permission text not null default 'edit' check (permission in ('view','comment','edit','full-edit')),
  created_by uuid references public.profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles,
  archive_reason text
);
create unique index spaces_name_key on public.spaces (lower(btrim(name)));

create table public.space_members (
  space_id uuid not null references public.spaces,
  profile_id uuid not null references public.profiles,
  added_by uuid references public.profiles,
  created_at timestamptz not null default now(),
  primary key (space_id, profile_id)
);
create index space_members_profile_idx on public.space_members (profile_id, space_id);

create table public.space_folders (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (space_id, id)
);
create unique index space_folders_name_key on public.space_folders (space_id, lower(btrim(name)));

create table public.space_lists (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces,
  folder_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (space_id, id),
  foreign key (space_id, folder_id) references public.space_folders (space_id, id)
);
create unique index space_lists_name_key on public.space_lists (space_id, folder_id, lower(btrim(name))) nulls not distinct;

create trigger touch_space before update on public.spaces for each row execute function public.touch_updated();
create trigger touch_space_folder before update on public.space_folders for each row execute function public.touch_updated();
create trigger touch_space_list before update on public.space_lists for each row execute function public.touch_updated();

alter table public.tickets
  add column kind text not null default 'individual' check (kind in ('individual','group')),
  add column space_id uuid references public.spaces,
  add column space_list_id uuid,
  add column tags text[] not null default '{}',
  add column estimate_minutes integer check (estimate_minutes >= 0),
  add column resolution_date_only boolean not null default false,
  add column archived_at timestamptz,
  add column archived_by uuid references public.profiles,
  add column archive_reason text,
  add column created_by uuid references public.profiles,
  add column workflow_version text not null default 'legacy' check (workflow_version in ('legacy','workspace')),
  add constraint ticket_space_scope check (
    (kind = 'individual' and space_id is null and space_list_id is null)
      or (kind = 'group' and space_id is not null)
  ),
  add constraint ticket_space_list_fk foreign key (space_id, space_list_id) references public.space_lists (space_id, id);
create index tickets_space_queue_idx on public.tickets (space_id, space_list_id, created_at desc, id)
  where archived_at is null and kind = 'group';

-- The workspace permits uncategorized tickets and an empty description.
-- Preserve the original requirements for callers on the legacy workflow.
alter table public.tickets
  alter column category_id drop not null,
  drop constraint tickets_description_check,
  add constraint tickets_workflow_fields_check check (
    char_length(btrim(description)) <= 10000 and (
      workflow_version = 'workspace'
      or (category_id is not null and char_length(btrim(description)) > 0)
    )
  );

alter table public.ticket_assignments
  add column effective_from timestamptz,
  add column ended_at timestamptz,
  add column ended_by uuid references public.profiles,
  add column end_reason text,
  add constraint assignment_lifetime_check check (
    (ended_at is null and ended_by is null and end_reason is null)
    or (effective_from is not null and ended_at is not null and ended_at >= effective_from and ended_by is not null)
  );
create unique index ticket_assignments_active_key on public.ticket_assignments (ticket_id, assignee_id)
  where effective_from is not null and ended_at is null;
create index ticket_assignments_active_staff_idx on public.ticket_assignments (assignee_id, ticket_id)
  where effective_from is not null and ended_at is null;

alter table public.ticket_status_history
  add column workflow_version text not null default 'legacy' check (workflow_version in ('legacy','workspace'));

alter table public.ticket_attachments
  add column mime_type text,
  add column size_bytes bigint check (size_bytes >= 0),
  add column sha256 text check (sha256 ~ '^[a-f0-9]{64}$'),
  add column internal boolean not null default false;

alter table public.notifications
  add column archived_at timestamptz,
  add column restored_at timestamptz,
  add column snoozed_until timestamptz,
  add column event_key text unique,
  add column event_type text;

alter table public.activity_logs
  add column target_type text,
  add column target_key text;

-- Until public discovery is approved, all Staff Space visibility is membership-based.
create function public.can_read_space(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.spaces s
    join public.profiles p on p.id = auth.uid() and p.active and p.archived_at is null
    where s.id = target and (
      p.role = 'admin' or (
        p.role = 'staff' and s.archived_at is null and exists (
          select 1 from public.space_members m where m.space_id = s.id and m.profile_id = p.id
        )
      )
    )
  )
$$;
revoke execute on function public.can_read_space(uuid) from public, anon, authenticated;
grant execute on function public.can_read_space(uuid) to authenticated;

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_folders enable row level security;
alter table public.space_lists enable row level security;
revoke all on public.spaces, public.space_members, public.space_folders, public.space_lists from public, anon, authenticated;
grant select on public.spaces, public.space_folders, public.space_lists to authenticated;
-- Membership rows contain actor metadata. Staff get projections through RPCs.
grant select on public.space_members to authenticated;
create policy spaces_read on public.spaces for select to authenticated using (public.can_read_space(id));
create policy space_members_read on public.space_members for select to authenticated
  using ((select public.current_role()) = 'admin' and public.can_read_space(space_id));
create policy space_folders_read on public.space_folders for select to authenticated using (public.can_read_space(space_id));
create policy space_lists_read on public.space_lists for select to authenticated using (public.can_read_space(space_id));

create or replace function public.current_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active and archived_at is null
$$;

create or replace function public.can_read_ticket(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tickets t
    join public.profiles p on p.id = auth.uid() and p.active and p.archived_at is null
    where t.id = target and (
      p.role = 'admin' or (
        t.archived_at is null and (
          (t.workflow_version = 'legacy' and t.kind = 'individual' and (
            (p.role = 'employee' and t.requester_id = p.id)
            or (p.role = 'support' and t.assignee_id = p.id)
            or (p.role = 'head' and t.department_id = p.department_id)
          ))
          or (t.workflow_version = 'workspace' and p.role = 'staff'
            and (t.kind = 'individual' or public.can_read_space(t.space_id))
            and exists (
              select 1 from public.ticket_assignments a where a.ticket_id = t.id
                and a.assignee_id = p.id and a.effective_from is not null and a.ended_at is null
            )
          )
        )
      )
    )
  )
$$;

alter policy profiles_read on public.profiles using (
  (select public.current_role()) is not null
    and (id = (select auth.uid()) or (select public.current_role()) = 'admin')
);

alter policy notifications_read on public.notifications using (
  recipient_id = (select auth.uid()) and public.can_read_ticket(ticket_id)
);

alter policy comments_read on public.ticket_comments using (
  public.can_read_ticket(ticket_id) and (
    not internal or (select public.current_role()) in ('admin','support','head')
    or ((select public.current_role()) = 'staff' and exists (
      select 1 from public.tickets t left join public.spaces s on s.id = t.space_id
      where t.id = ticket_id and (t.kind = 'individual' or s.permission in ('edit','full-edit'))
    ))
  )
);

alter policy attachments_read on public.ticket_attachments using (
  public.can_read_ticket(ticket_id) and (not internal or (select public.current_role()) = 'admin')
);

create or replace function public.can_read_attachment(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ticket_attachments a where a.object_path = path and public.can_read_ticket(a.ticket_id)
      and (not a.internal or (select public.current_role()) = 'admin')
  )
$$;

create function public.is_linked_attachment(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(path,'/',1) = auth.uid()::text
    and exists (select 1 from public.ticket_attachments a where a.object_path = path)
$$;
revoke execute on function public.is_linked_attachment(text) from public, anon, authenticated;
grant execute on function public.is_linked_attachment(text) to authenticated;

alter policy read_ticket_attachment on storage.objects using (
  bucket_id = 'ticket-attachments' and (
    public.can_read_attachment(name) or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and (select public.current_role()) = 'employee'
      and not public.is_linked_attachment(name)
    )
  )
);
alter policy remove_unlinked_upload on storage.objects using (
  bucket_id = 'ticket-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.current_role()) = 'employee' and not public.is_linked_attachment(name)
);
