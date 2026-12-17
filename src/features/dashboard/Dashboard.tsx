import { TicketAssignees } from '../../components/TicketAssignees'
import { Avatar, StatCards, ActivityRows } from '../../components/Overview'
import { Distribution, VolumeChart } from '../../components/TicketCharts'
import { manilaDay, dateLabel } from '../../lib/dates'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CheckCircle2, Clock3, ChevronRight, Layers3, Ticket as TicketIcon } from 'lucide-react'
import { ticketAssignees, openTicket, overdue, type Activity, type Profile, type Staff, type Ticket } from '../../lib/service-desk'
import { records, rpc } from '../../services/workspace'
import { Badge, Empty, Panel, QueryState, Title } from '../../components/ui'
import { useQuery } from '../../lib/async-state'
import { RoleQueue } from './RoleModules'

function teamMetrics(tickets:Ticket[],staff:Staff[]) {
  const groups = new Map(staff.map(person=>[person.id,{ name:person.full_name, photo:person.avatar_url, active:person.active_count, resolved:0 }]))
  const supplied = new Set(groups.keys())
  for (const ticket of tickets) for (const assignee of ticketAssignees(ticket)) {
    const person = groups.get(assignee.id) ?? { name:assignee.name, photo:assignee.avatar_url, active:0, resolved:0 }
    if (ticket.resolved_at) person.resolved++
    if (!supplied.has(assignee.id) && openTicket(ticket)) person.active++
    groups.set(assignee.id,person)
  }
  return [...groups].map(([id,person])=>({id,...person})).sort((a,b)=>b.active-a.active || a.name.localeCompare(b.name))
}

function TeamRows({ tickets, staff }: { tickets: Ticket[]; staff: Staff[] }) {
  const people = teamMetrics(tickets,staff)
  const max = Math.max(1,...people.map(person=>person.active))
  return people.length ? <div className="team-list">
    {people.map(person=><div className="team-row" key={person.id}>
      <Avatar name={person.name} photo={person.photo} mini/><div><strong>{person.name}</strong><small>{person.active} active · {person.resolved} resolved</small></div>
      <progress value={person.active} max={max} aria-label={person.name + ' active workload'}/>
    </div>)}
  </div> : <Empty text="No staff assignments in this scope."/>
}

function RecentTicketTable({ tickets }: { tickets: Ticket[] }) {
  const rows = tickets.slice(0,6)
  return <Panel title="Recent tickets" actions={<Link to="/tickets" className="text-link">View all tickets <ChevronRight size={14}/></Link>}>
    {rows.length ? <div className="table-scroll"><table className="recent-table"><thead><tr>
      <th>Ticket</th><th>Requester</th><th>Priority</th><th>Assigned staff</th><th>Status</th><th>Updated</th><th><span className="sr-only">Actions</span></th>
    </tr></thead><tbody>{rows.map(ticket=><tr key={ticket.id}>
      <td><Link className="ticket-table-link" to={'/tickets/'+ticket.id}>{ticket.subject}<small>{ticket.number}</small></Link></td><td>{ticket.requester_name}</td><td><Badge value={ticket.priority}/></td>
      <td><TicketAssignees ticket={ticket}/></td><td><Badge value={ticket.status}/></td><td>{dateLabel(ticket.updated_at)}</td>
      <td><Link title="Open ticket" aria-label={'Open '+ticket.number} className="button secondary icon-button" to={'/tickets/'+ticket.id}><ArrowUpRight size={15}/></Link></td>
    </tr>)}</tbody></table></div> : <Empty text="Tickets will appear here when you have requests to review."/>}
  </Panel>
}

export function Dashboard({ profile }: { profile: Profile }) {
  const query = useQuery(async () => {
    const [tickets,activity,staff] = await Promise.all([
      records<Ticket>('tickets',undefined,'created_at'),
      records<Activity>('activity_logs',undefined,'created_at'),
      rpc('staff_workload'),
    ])
    return { tickets,activity,staff }
  },[profile.id,profile.role], true)
  const first = profile.full_name.trim().split(/\s+/)[0]
  const title = 'Good morning, '+first+'.'
  return <>
    <Title title={title} description="Here's what's happening across your support operations." actions={ <Link to="/tickets" className="button secondary">View ticket queue <ArrowUpRight size={16}/></Link>}/>
    <QueryState query={query}>{data=>{
      const tickets = data.tickets
      const active = tickets.filter(openTicket)
      const resolved = tickets.filter(ticket=>ticket.resolved_at)
      const overdueCount = tickets.filter(overdue).length
      const today = manilaDay(new Date())
      const week = Date.now()-7*86400000
      const previousWeek = week-7*86400000
      const submitted = tickets.filter(ticket=>Date.parse(ticket.created_at)>=week).length
      const previous = tickets.filter(ticket=>Date.parse(ticket.created_at)>=previousWeek&&Date.parse(ticket.created_at)<week).length
      const canCompare = tickets.some(ticket=>Date.parse(ticket.created_at)<previousWeek)
      const difference = submitted-previous
      const metrics = [
        {label:'Total Tickets',value:tickets.length,note:canCompare?(difference>0?'+':'')+difference+' submissions vs. prior 7 days':submitted+' submitted in the last 7 days',icon:TicketIcon},
        {label:'Active Tickets',value:active.length,note:active.filter(ticket=>ticket.status==='Open').length+' to do',icon:Layers3,tone:'violet'},
        {label:'Completed',value:resolved.length,note:resolved.filter(ticket=>manilaDay(ticket.resolved_at!)===today).length+' resolved today',icon:CheckCircle2,tone:'green'},
        {label:'Overdue Tickets',value:overdueCount,note:'Past resolution deadline',icon:Clock3,tone:'amber'},
      ]
      return <>
        <h2 className="section-eyebrow">Operational overview</h2>
        <StatCards items={metrics} className="dashboard-kpis"/>
        <div className="analytics-grid"><RoleQueue role="admin" tickets={tickets}/><Panel title="Staff overview"><TeamRows tickets={tickets} staff={data.staff}/></Panel></div>
        <div className="analytics-grid"><VolumeChart tickets={tickets}/><Distribution tickets={tickets}/></div>
        <div className="dashboard-stack"><RecentTicketTable tickets={tickets}/><Panel title="Recent activity"><ActivityRows rows={data.activity.slice(0,6)}/></Panel></div>
        
      </>
    }}</QueryState>
  </>
}
