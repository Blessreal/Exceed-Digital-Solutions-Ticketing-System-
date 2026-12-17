import { ticketAssignees, type Assignee, type Ticket } from '../lib/service-desk'
import { Avatar } from './Overview'
import { AvailabilityAvatar } from './AvailabilityAvatar'

export function AssigneeName({ person }: { person: Pick<Assignee, 'name' | 'avatar_url'> & { id?: string } }) {
  return <span className="assignee-name">
    {person.id ? <AvailabilityAvatar id={person.id} name={person.name} photo={person.avatar_url} mini/>
      : <Avatar name={person.name} photo={person.avatar_url} mini/>}
    <span title={person.name}>{person.name}</span>
  </span>
}

export function TicketAssignees({ ticket }: { ticket: Ticket }) {
  const people = ticketAssignees(ticket)
  return <span className="ticket-assignees">
    {people.map(person => <AssigneeName key={person.id} person={person}/>)}
  </span>
}
