import { ticketAssignees } from '../lib/service-desk'
import type { MockData } from './data'
import { spacesFor } from './space-model'

export function purgeArchivedRecords(db: MockData) {
  const tickets = db.tickets.filter(ticket => !ticket.archived_at)
  const ticketIds = new Set(tickets.map(ticket => ticket.id))
  const spaces = spacesFor(db)
  const archivedSpaces = new Set(spaces.filter(space => space.archived || space.archived_at).map(space => space.id))
  const archivedUsers = new Set(db.profiles.filter(profile => profile.archive).map(profile => profile.id))
  const archivedDepartments = new Set(db.departments.filter(department => department.archive).map(department => department.id))
  const archivedCategories = new Set(db.ticket_categories.filter(category => category.archive).map(category => category.id))
  const profiles = db.profiles.filter(profile => !profile.archive)

  const blocked = tickets.find(ticket =>
    (ticket.space_id && archivedSpaces.has(ticket.space_id)) ||
    archivedUsers.has(ticket.requester_id) || ticketAssignees(ticket).some(person => archivedUsers.has(person.id)) ||
    (ticket.assignee_id && archivedUsers.has(ticket.assignee_id)) ||
    archivedDepartments.has(ticket.department_id) || archivedCategories.has(ticket.category_id))
  if (blocked) throw new Error(`Resolve the archived references on ${blocked.number} before clearing the archive. Restore the referenced record or move or archive the ticket as appropriate.`)
  if (profiles.some(profile => profile.department_id && archivedDepartments.has(profile.department_id))) {
    throw new Error('Update the department of any remaining account linked to an archived department before clearing the archive.')
  }

  db.tickets = tickets
  db.profiles = profiles
  db.departments = db.departments.filter(department => !department.archive)
  db.ticket_categories = db.ticket_categories.filter(category => !category.archive)
  if (db.teamGroups) {
    db.teamGroups = spaces.filter(space => !archivedSpaces.has(space.id)).map(space => ({
      ...space,
      memberIds: space.memberIds.filter(id => !archivedUsers.has(id)),
      creatorId: space.creatorId && archivedUsers.has(space.creatorId) ? undefined : space.creatorId,
    }))
  }
  db.ticket_comments = db.ticket_comments.filter(row => ticketIds.has(row.ticket_id))
  db.ticket_resolutions = db.ticket_resolutions.filter(row => ticketIds.has(row.ticket_id))
  db.ticket_status_history = []
  db.ticket_assignments = []
  db.activity_logs = []

  const attachments = db.ticket_attachments.filter(file => ticketIds.has(file.ticket_id))
  const retainedPaths = new Set(attachments.map(file => file.object_path))
  db.purgeAttachmentPaths = [...new Set([
    ...(db.purgeAttachmentPaths ?? []),
    ...db.ticket_attachments.filter(file => !ticketIds.has(file.ticket_id)).map(file => file.object_path),
  ])].filter(path => !retainedPaths.has(path))
  db.ticket_attachments = attachments
  db.notifications = db.notifications.filter(item => ticketIds.has(item.ticket_id) && !archivedUsers.has(item.recipient_id))
}
