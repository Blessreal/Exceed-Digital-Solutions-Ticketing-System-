import { openTicket, overdue, responseOverdue, type Ticket } from './service-desk'

export type Queue = 'assigned' | 'overdue' | 'priority' | 'in-progress' | 'my-tickets' | 'awaiting-action' | 'resolved' | 'past-deadline'
export const queueLabels: Record<Queue,string> = {
  assigned:'To do & starting', overdue:'Overdue', priority:'Urgent', 'in-progress':'In progress',
  'my-tickets':'My tickets', 'awaiting-action':'Awaiting action', resolved:'Resolved', 'past-deadline':'Past resolution deadline',
}
const urgent = (ticket:Ticket) => ticket.priority === 'High' || ticket.priority === 'Critical' || overdue(ticket) || responseOverdue(ticket)
export function ticketsForQueue(tickets:Ticket[], queue:string|null) {
  switch(queue) {
    case 'assigned': return tickets.filter(ticket=>ticket.status==='Assigned' || ticket.status==='Open')
    case 'overdue': return tickets.filter(ticket=>overdue(ticket)||responseOverdue(ticket))
    case 'priority': return tickets.filter(ticket=>openTicket(ticket)&&urgent(ticket))
    case 'in-progress': return tickets.filter(ticket=>ticket.status==='In Progress')
    case 'awaiting-action': return tickets.filter(ticket=>ticket.status==='Open'||ticket.status==='Assigned')
    case 'resolved': return tickets.filter(ticket=>ticket.status==='Resolved')
    case 'past-deadline': return tickets.filter(overdue)
    default: return tickets
  }
}
