import { queueLabels, ticketsForQueue, type Queue } from '../../lib/ticket-queues'
import { useState } from 'react'
import { ChevronRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { resolutionDueLabel } from '../../lib/dates'
import { overdue, responseOverdue, type Ticket } from '../../lib/service-desk'
import { Badge, Empty, Panel } from '../../components/ui'

export function RoleQueue({ role,tickets }: { role:'admin'|'staff'; tickets:Ticket[] }) {
  const queues:Queue[] = role==='admin'?['assigned','overdue','priority']:['assigned','in-progress','priority']
  const [queue,setQueue] = useState<Queue>(queues[0])
  const rows = [...ticketsForQueue(tickets,queue)].sort((a,b)=>{
    const deadline = (ticket:Ticket) => !ticket.responded_at ? Math.min(Date.parse(ticket.response_due_at),Date.parse(ticket.resolution_due_at)) : Date.parse(ticket.resolution_due_at)
    return deadline(a)-deadline(b) || a.created_at.localeCompare(b.created_at)
  })
  const href = '/tickets?queue='+queue
  return <Panel title={role==='admin'?'Triage queue':'My work queue'} actions={<Link className="text-link" to={href}>View queue <ChevronRight size={14}/></Link>}>
    <div className="role-queue-tabs segmented" aria-label="Ticket queue">
      {queues.map(item=><button key={item} type="button" aria-pressed={queue===item} onClick={()=>setQueue(item)}>{queueLabels[item]} <span className="queue-count">{ticketsForQueue(tickets,item).length}</span></button>)}
    </div>
    {rows.length?<ul className="priority-list">{rows.slice(0,5).map(ticket=><li key={ticket.id}><Link to={'/tickets/'+ticket.id}>
      <span className={'urgency-icon '+(overdue(ticket)||responseOverdue(ticket)?'overdue':'')}><Clock3 size={16}/></span>
      <span className="priority-item"><strong>{ticket.subject}</strong><small>{ticket.number} · {overdue(ticket)?'Resolution overdue':responseOverdue(ticket)?'Response overdue':'Due '+resolutionDueLabel(ticket)}</small></span><Badge value={ticket.priority}/>
    </Link></li>)}</ul>:<Empty text={'No '+queueLabels[queue].toLowerCase()+' tickets in this queue.'}/>}
  </Panel>
}
