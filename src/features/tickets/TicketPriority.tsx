import { ActionFeedback } from '../../components/ui'
import { useAction } from '../../lib/async-state'
import type { Ticket } from '../../lib/service-desk'
import { rpc } from '../../services/workspace'
import { PriorityDropdown } from './PriorityDropdown'

export function TicketPriority({ ticket }: { ticket: Ticket }) {
  const action = useAction()
  return <>
    <PriorityDropdown inline disabled={action.pending} value={ticket.priority ?? ''} onChange={priority => {
      if (!priority || priority === ticket.priority) return
      void action.run(() => rpc('update_ticket_priority', { p_ticket: ticket.id, p_priority: priority }))
    }}/>
    <ActionFeedback action={action}/>
  </>
}
