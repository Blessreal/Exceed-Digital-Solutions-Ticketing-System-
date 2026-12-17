import type { Department, Profile, Settings, Staff, Ticket } from '../lib/service-desk'
import type { TeamGroup } from '../lib/spaces'
import { isReviewAttachment, reviewAttachmentHelp } from '../lib/review-attachments'
import { ticketFiles } from './attachments'
import { supabaseClient, unwrap } from './supabase'

export type HostedSpace = {
  id: string; name: string; description: string; is_private: boolean; archived_at: string | null
  icon: string; color: string; permission: TeamGroup['permission']; created_by: string | null
  members: Pick<Profile, 'id' | 'full_name' | 'role' | 'avatar_url'>[]
  folders: { id: string; name: string }[]
  lists: { id: string; name: string; folder_id: string | null }[]
}

export async function hostedRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return unwrap(await supabaseClient().rpc(name, args)) as T
}

async function pages<T>(load: (start: number, end: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows: T[] = []
  const batchSize = 200
  for (let offset = 0; ; offset += batchSize) {
    const page = unwrap(await load(offset, offset + batchSize - 1)) as T[]
    rows.push(...page)
    if (page.length < batchSize) return rows
  }
}

type ArchivedRow = {
  archived_at?: string | null; archived_by?: string | null; archive_reason?: string | null; was_active?: boolean | null
}

export async function hostedRecords<T>(table: string, filter?: [string,string], sort = 'id', includeArchived = false): Promise<T[]> {
  const db = supabaseClient()
  if (table === 'notifications') {
    return pages<T>((from,to) => {
      const rows = db.rpc('workspace_inbox')
      return (filter ? rows.eq(filter[0],filter[1]) : rows).range(from,to)
    })
  }
  if (table === 'tickets') {
    const tickets = await pages<Ticket>((from, to) => db.rpc('workspace_read_tickets',
      filter?.[0] === 'id' ? { target: filter[1] } : {}).range(from,to))
    return tickets.filter(ticket => (includeArchived || (!ticket.archived_at && !ticket.space_archived)) &&
      (!filter || String(ticket[filter[0] as keyof Ticket]) === filter[1]))
      .sort((a,b) => String(b[sort as keyof Ticket] ?? '').localeCompare(String(a[sort as keyof Ticket] ?? '')) || a.id.localeCompare(b.id)) as T[]
  }
  return pages<T>((from, to) => {
    let request = db.from(table).select('*')
    if (filter) request = request.eq(filter[0],filter[1])
    if (!includeArchived && ['profiles','departments','ticket_categories'].includes(table)) request = request.is('archived_at',null)
    const ordered = request.order(sort,{ ascending: false })
    return (sort === 'id' ? ordered : ordered.order('id')).range(from,to)
  })
}

export async function hostedSingle<T>(table: string, column: string, value: string | boolean): Promise<T> {
  const rows = await hostedRecords<T & Record<string, unknown>>(table, typeof value === 'string' ? [column,value] : undefined, 'id',true)
  const result = rows.find(row => row[column] === value)
  if (!result) throw new Error('This record is unavailable or outside your access.')
  return result
}

const toGroup = (space: HostedSpace): TeamGroup => ({
  id: space.id, name: space.name, description: space.description, isPrivate: space.is_private,
  archived: Boolean(space.archived_at), archived_at: space.archived_at ?? undefined,
  icon: space.icon, color: space.color, permission: space.permission, creatorId: space.created_by ?? undefined,
  memberIds: space.members.map(member => member.id), folders: space.folders,
  lists: space.lists.map(list => ({ id: list.id, name: list.name, folderId: list.folder_id })),
})

const spaceRows = () => pages<HostedSpace>((from,to) => supabaseClient().rpc('workspace_spaces').range(from,to))

export async function hostedSpaceQueues() {
  const [spaces, settings] = await Promise.all([spaceRows(), hostedSingle<Settings>('system_settings','id',true)])
  const active = spaces.filter(space => !space.archived_at)
  const queues = await Promise.all(active.map(space => pages<Ticket>((from,to) =>
    supabaseClient().rpc('workspace_read_tickets',{ space_scope: space.id }).range(from,to))))
  return [{ id: 'service-operations', name: 'Spaces', members: [...new Map(active.flatMap(space => space.members)
    .map(member => [member.id,member])).values()], tickets: queues.flat(), groups: spaces.map(toGroup), settings }]
}

export async function hostedRoutingOptions() {
  const [profiles, spaces, departments, workload, settings] = await Promise.all([
    hostedRecords<Profile>('profiles'), spaceRows(), hostedRecords<Department>('departments'),
    hostedRpc<Staff[]>('staff_workload'), hostedSingle<Settings>('system_settings','id',true),
  ])
  const counts = new Map(workload.map(person => [person.id, Number(person.active_count)]))
  const people = profiles.filter(person => person.active && person.role === 'staff').sort((a,b) =>
    (settings.smart_assignment ? (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0) : 0) || a.full_name.localeCompare(b.full_name))
  return { spaces: spaces.filter(space => !space.archived_at).map(toGroup), people,
    canCreateTickets: departments.some(department => department.active) }
}

export async function hostedSubmitForReview(ticketId: string, remarks: string, files: readonly File[]) {
  if (files.some(file => !isReviewAttachment(file))) throw new Error(reviewAttachmentHelp)
  const { user } = unwrap(await supabaseClient().auth.getUser())
  if (!user) throw new Error('Sign in to submit a ticket for review.')
  const uploads: { path: string; name: string }[] = []
  try {
    for (const file of files) {
      const path = user.id + '/' + ticketId + '/' + crypto.randomUUID()
      await ticketFiles.upload(path,file)
      uploads.push({ path, name: file.name })
    }
    await hostedRpc('workspace_submit_for_review',{ target:ticketId, remarks, files: uploads })
  } catch (error) {
    await ticketFiles.removeBatch(uploads.map(file => file.path)).catch(() => {})
    throw error
  }
}

export async function hostedCommand<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  switch (name) {
    case 'manage_profile': {
      const response = await supabaseClient().functions.invoke<{ id?: string; error?: string }>('provision-user', { body: args })
      if (response.error) {
        const context = 'context' in response.error ? response.error.context : undefined
        const body = context instanceof Response ? await context.json().catch(() => null) : null
        throw new Error(body?.error ?? response.error.message)
      }
      if (!response.data?.id) throw new Error(response.data?.error ?? 'Account provisioning did not return an account.')
      return response.data.id as T
    }
    case 'submit_ticket':
      return hostedRpc<T>('workspace_create_with_files',{
        title:args.p_subject, body:args.p_description, category:args.p_category || null, importance:args.p_priority,
        ticket_kind:args.p_kind, space:args.p_space || null, list:args.p_list || null, owners:args.p_assignees,
        due_on:args.p_due, due_time:args.p_due_time || null, labels:args.p_tags, files:args.p_attachments,
      })
    case 'change_ticket_status':
      return hostedRpc<T>('workspace_change_status',{ target:args.p_ticket, next_status:args.p_status,
        remarks:args.p_remarks ?? '', resolution:args.p_resolution ?? null, actions:args.p_actions ?? null })
    case 'staff_workload':
    case 'manage_category':
    case 'manage_department':
    case 'read_notifications':
      return hostedRpc<T>(name,args)
    case 'manage_settings':
      return hostedRpc<T>(name,{ ...args, p_reopen:false })
    case 'delete_ticket':
    case 'purge_archive_and_activity': {
      const result = await hostedRpc<T>('workspace_command',{ command:name, args })
      try {
        unwrap(await supabaseClient().functions.invoke('provision-user',{ body:{ p_operation:'cleanup_attachments' } }))
      } catch {
        window.dispatchEvent(new CustomEvent('exceed:toast',{ detail:'Records cleared. Hosted file or account cleanup is queued.' }))
      }
      return result
    }
    case 'list_directory_archive': {
      const collections = [['profiles','user','full_name'],['departments','department','name'],['ticket_categories','category','name']] as const
      const sets = await Promise.all(collections.map(async ([table, kind, label]) =>
        (await hostedRecords<ArchivedRow & { id:string; full_name?:string; name?:string }>(table,undefined,'id',true))
          .filter(row => row.archived_at).map(row => ({
            id:row.id, name:row[label], kind,
            archive:{ archived_at:row.archived_at, actor_id:row.archived_by, actor_name:'', reason:row.archive_reason, was_active:row.was_active },
          }))))
      return sets.flat() as T
    }
    default:
      return hostedRpc<T>('workspace_command',{ command:name, args })
  }
}
