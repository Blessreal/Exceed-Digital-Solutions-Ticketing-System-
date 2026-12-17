import type { SpacePermission } from './spaces'


export const roles = { admin: 'Admin', staff: 'Staff' }
export type Role = keyof typeof roles
export const statuses = ['Open', 'Assigned', 'In Progress', 'On Hold', 'Resolved', 'Closed'] as const
export const priorities = ['Low', 'Medium', 'High', 'Critical'] as const
export type Status = typeof statuses[number]
const statusLabels: Record<Status, string> = {
  Open: 'TO DO',
  Assigned: 'IN PROGRESS',
  'In Progress': 'FOR REVIEW',
  'On Hold': 'FOR REVISION',
  Resolved: 'COMPLETE',
  Closed: 'COMPLETE',
}
export const statusLabel = (value: string) => Object.hasOwn(statusLabels, value) ? statusLabels[value as Status] : value
export const workflowStatuses = ['Open', 'Assigned', 'In Progress', 'On Hold', 'Resolved'] as const
export const workflowStatus = (status: Status) => status === 'Closed' ? 'Resolved' : status
export type Priority = typeof priorities[number]
const priorityLabels: Record<Priority, string> = { Critical: 'Urgent', High: 'High', Medium: 'Normal', Low: 'Low' }
export const isPriority = (value: unknown): value is Priority => priorities.some(priority => priority === value)
export const priorityLabel = (value: Priority | null) => value === null ? 'No priority' : priorityLabels[value]
export const priorityRank = (value: Priority | null) => value === null ? -1 : priorities.indexOf(value)
export type DirectoryKind = 'user' | 'department' | 'category'
export type DirectoryArchive = { reason: string; actor_id: string; actor_name: string; archived_at: string; was_active: boolean }
export type DirectoryArchiveEntry = { id: string; name: string; kind: DirectoryKind; archive: DirectoryArchive }
export type Department = { id: string; name: string; active: boolean; archive?: DirectoryArchive }
export type Profile = { id: string; full_name: string; email: string; role: Role; department_id: string | null; active: boolean; created_at?: string; avatar_url?: string; archive?: DirectoryArchive }
export type Assignee = { id: string; name: string; avatar_url?: string }
export type TicketKind = 'individual' | 'group'
export type Ticket = {
  id: string; number: string; subject: string; description: string; requester_id: string; requester_name: string
  requester_email: string; department_id: string; department_name: string; category_id: string; category_name: string
  priority: Priority | null; status: Status; assignee_id: string | null; assignee_name: string | null; created_at: string
  archived_at?: string; archived_by?: string | null; archive_reason?: string | null; kind?: TicketKind; space_id: string | null; space_name?: string; space_visible?: boolean; space_permission?: SpacePermission; space_archived?: boolean; space_list_id?: string
  assignees?: Assignee[]; tags?: string[]; estimate_minutes?: number | null
  updated_at: string; responded_at: string | null; resolved_at: string | null; response_due_at: string; resolution_due_at: string; resolution_date_only?: boolean
}
export type AssignmentLifetime = {
  effective_from?: string | null
  ended_at?: string | null
  ended_by?: string | null
  end_reason?: string | null
}
export type Notification = {
  id: string; ticket_id: string; title: string; message: string; created_at: string; read_at: string | null
  archived_at?: string | null; restored_at?: string | null; snoozed_until?: string | null
  event_type?: string | null; event_key?: string | null
}
export type Settings = { allow_reopen: boolean; response_hours: number; resolution_hours: number; smart_assignment: boolean }
export type Staff = { id: string; full_name: string; active_count: number; avatar_url?: string }
export type Activity = { id: string; ticket_id: string | null; action: string; details: string; actor_name: string; created_at: string }

export const openTicket = (ticket: Ticket) => !['Resolved', 'Closed'].includes(ticket.status)
export const overdue = (ticket: Ticket) => openTicket(ticket) && Date.parse(ticket.resolution_due_at) < Date.now()
export const responseOverdue = (ticket: Ticket) => openTicket(ticket) && !ticket.responded_at && Date.parse(ticket.response_due_at) < Date.now()

export function ticketAssignees(ticket: Ticket): Assignee[] {
  return ticket.assignees ?? (ticket.assignee_id ? [{ id: ticket.assignee_id, name: ticket.assignee_name ?? '' }] : [])
}

export const ticketKind = (ticket: Ticket): TicketKind => ticket.kind ?? (ticket.space_id && ticketAssignees(ticket).length > 1 ? 'group' : 'individual')

export const assignedTo = (ticket: Ticket, id: string) => ticketAssignees(ticket).some(person => person.id === id)
export const assigneeLabel = (ticket: Ticket) => ticketAssignees(ticket).map(person => person.name).filter(Boolean).join(', ')

export function canEditTicket(ticket: Ticket, actor: Pick<Profile, 'id' | 'role'>) {
  return actor.role === 'admin' || assignedTo(ticket, actor.id)
}

export function allowedTransitions(ticket: Ticket, role: Role): Status[] {
  if (ticket.archived_at || ticket.space_archived ||
      (role === 'staff' && (ticket.space_permission === 'comment' || ticket.space_permission === 'view'))) return []
  switch (ticket.status) {
    case 'Open': return role === 'admin' || ticketAssignees(ticket).length > 0 ? ['Assigned'] : []
    case 'Assigned': return ['In Progress']
    case 'In Progress': return role === 'admin' ? ['On Hold', 'Resolved'] : []
    case 'On Hold': return role === 'admin' ? ['In Progress', 'Resolved'] : ['In Progress']
    default: return []
  }
}
