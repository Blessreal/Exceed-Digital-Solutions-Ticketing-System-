import type { MockData } from './data'
import { assignedTo, ticketKind, type Profile, type Ticket } from '../lib/service-desk'
import { canSeeSpace } from '../lib/spaces'

export const spacesFor = (db: MockData) => db.teamGroups ?? []

export function ticketSpace(db: MockData, ticket: Ticket) {
  return ticketKind(ticket) === 'group' ? spacesFor(db).find(space => space.id === ticket.space_id) : undefined
}

export function canReadTicket(db: MockData, actor: Profile, ticket: Ticket) {
  if (!actor.active) return false
  if (actor.role === 'admin') return true
  if (!assignedTo(ticket, actor.id)) return false
  if (ticketKind(ticket) === 'individual') return true
  const space = ticketSpace(db, ticket)
  return !!space && canSeeSpace(space, actor)
}

export function activeTicketScope(db: MockData, ticket: Ticket) {
  if (ticket.archived_at) return false
  if (ticketKind(ticket) === 'individual') return true
  const space = ticketSpace(db, ticket)
  return !!space && !space.archived
}
