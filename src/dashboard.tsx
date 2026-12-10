import { Link } from 'react-router-dom'
import { Activity as ActivityIcon, ArrowUpRight, CheckCircle2, CircleAlert, Clock3, Layers3, ListTodo, Plus, Ticket as TicketIcon } from 'lucide-react'
import { dateLabel, openTicket, overdue, records, responseOverdue, roles, rpc, statuses, type Activity, type Notification, type Profile, type Staff, type Ticket } from './data'
import { Badge, Empty, Panel, QueryState, Title, useQuery } from './ui'

export function grouped<T>(rows: T[], get: (row: T) => string) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const name = get(row)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function monthKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Asia/Manila' }).formatToParts(date)
    .filter(part => part.type === 'year' || part.type === 'month').map(part => part.value).join('-')
}

function MonthTrend({ tickets }: { tickets: Ticket[] }) {
  const [year, month] = monthKey(new Date()).split('-').map(Number)
  const months = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(year, month - 6 + i, 1)))
  const counts = months.map(month => tickets.filter(ticket => monthKey(new Date(ticket.created_at)) === monthKey(month)).length)
  const max = Math.max(1, ...counts)
  return <div className="columns" role="img" aria-label={months.map((month, i) => month.toLocaleDateString('en', { month: 'short' }) + ' ' + counts[i]).join(', ')}>
    {months.map((month, i) => <div className="column" key={month.toISOString()}>
      <div className="column-track"><div className="column-bar" style={{ height: (counts[i] / max * 100) + '%' }}><span>{counts[i] || ''}</span></div></div>
      <span>{month.toLocaleDateString('en', { month: 'short', timeZone: 'UTC' })}</span>
    </div>)}
  </div>
}

export function Breakdown({ data }: { data: { name: string; count: number }[] }) {
  const max = Math.max(1, ...data.map(row => row.count))
  return data.length ? <div className="breakdown">{data.map(row => <div key={row.name}>
    <div><span>{row.name}</span><strong>{row.count}</strong></div>
    <progress value={row.count} max={max} aria-label={row.name}/>
  </div>)}</div> : <Empty/>
}

export function TicketRows({ tickets }: { tickets: Ticket[] }) {
  return tickets.length ? <div className="divide-y divide-slate-100">{tickets.map(ticket => <Link className="ticket-row" to={'/tickets/' + ticket.id} key={ticket.id}>
    <span className="row-icon"><TicketIcon size={17}/></span>
    <span className="min-w-0 flex-1"><strong>{ticket.subject}</strong><small>{ticket.number} · {ticket.category_name}</small></span>
    <Badge value={ticket.status}/><ArrowUpRight size={15} className="hidden text-slate-400 sm:block"/>
  </Link>)}</div> : <Empty text="No tickets to show."/>
}

export function ActivityRows({ rows }: { rows: Activity[] }) {
  return rows.length ? <ol className="activity-list">{rows.map(row => <li key={row.id}>
    <span className="row-icon"><ActivityIcon size={15}/></span><div className="min-w-0">
      {row.ticket_id ? <Link className="text-link font-semibold" to={'/tickets/' + row.ticket_id}>{row.action}</Link> : <strong>{row.action}</strong>}
      <p>{row.actor_name}{row.details && ' · ' + row.details}</p><small>{dateLabel(row.created_at)}</small>
    </div>
  </li>)}</ol> : <Empty text="No recent activity."/>
}

export function Dashboard({ profile }: { profile: Profile }) {
  const query = useQuery(async () => {
    const [tickets, activity, notifications, staff] = await Promise.all([
      records<Ticket>('tickets', undefined, 'created_at'),
      profile.role !== 'employee' ? records<Activity>('activity_logs', undefined, 'created_at') : Promise.resolve([]),
      profile.role === 'employee' ? records<Notification>('notifications', undefined, 'created_at') : Promise.resolve([]),
      profile.role === 'admin' ? rpc<Staff[]>('staff_workload') : Promise.resolve([]),
    ])
    return { tickets, activity, notifications, staff }
  }, [profile.id, profile.role])
  const heading = { admin: 'Overview', support: 'Support dashboard', head: 'Department overview', employee: 'My dashboard' }[profile.role]
  return <>
    <Title title={heading} description={roles[profile.role] + ' workspace'} actions={profile.role === 'employee'
      ? <Link className="button primary" to="/tickets/new"><Plus size={18}/> Submit new ticket</Link>
      : <Link className="button secondary" to="/tickets">View tickets <ArrowUpRight size={16}/></Link>}/>
    <QueryState query={query}>{({ tickets, activity, notifications, staff }) => {
      const isAdmin = profile.role === 'admin'
      const isSupport = profile.role === 'support'
      const isHead = profile.role === 'head'
      const isEmployee = profile.role === 'employee'
      const count = (status: string) => tickets.filter(ticket => ticket.status === status).length
      const resolved = tickets.filter(ticket => ticket.resolved_at)
      const average = resolved.length ? (resolved.reduce((total, ticket) => total + Date.parse(ticket.resolved_at!) - Date.parse(ticket.created_at), 0) / resolved.length / 3600000).toFixed(1) + ' h' : '—'
      const metrics = [
        { label: isHead ? 'Department tickets' : isSupport ? 'My assigned tickets' : isEmployee ? 'My total tickets' : 'Total tickets', value: tickets.length, icon: TicketIcon, tone: 'blue' },
        { label: isSupport ? 'New assignments' : 'Open tickets', value: count(isSupport ? 'Assigned' : 'Open'), icon: ListTodo, tone: 'cyan' },
        ...(isAdmin ? [{ label: 'Assigned tickets', value: count('Assigned'), icon: Layers3, tone: 'blue' }] : []),
        { label: 'In progress', value: count('In Progress'), icon: ActivityIcon, tone: 'violet' },
        ...(isSupport ? [{ label: 'On hold', value: count('On Hold'), icon: Clock3, tone: 'amber' }] : []),
        { label: 'Resolved tickets', value: count('Resolved'), icon: CheckCircle2, tone: 'green' },
        ...(isAdmin || isEmployee ? [{ label: 'Closed tickets', value: count('Closed'), icon: CheckCircle2, tone: 'slate' }] : []),
        ...(!isEmployee ? [{ label: 'Overdue tickets', value: tickets.filter(overdue).length, icon: CircleAlert, tone: 'red' }] : []),
        ...(isHead ? [{ label: 'Average resolution time', value: average, icon: Clock3, tone: 'amber' }] : []),
      ]
      return <>
        {(tickets.some(overdue) || tickets.some(responseOverdue)) && !isEmployee && <div className="feedback notice mb-5"><CircleAlert size={18}/><span>{tickets.filter(overdue).length} overdue resolution deadlines · {tickets.filter(responseOverdue).length} overdue response deadlines</span><Link to="/reports?type=overdue" className="text-link ml-auto">View report</Link></div>}
        <div className="metrics">{metrics.map(({ label, value, icon: Icon, tone }) => <div className="metric panel" key={label}><span className={'metric-icon tone-' + tone}><Icon size={19}/></span><span>{label}</span><strong>{value}</strong></div>)}</div>
        {(isAdmin || isHead) && <div className="dashboard-grid">
          <Panel title={isHead ? 'Department ticket trends' : 'Monthly ticket trends'}><p className="panel-caption">Tickets submitted in the last six months</p><MonthTrend tickets={tickets}/></Panel>
          <Panel title={isAdmin ? 'Ticket status distribution' : 'Support staff performance'}><Breakdown data={isAdmin ? statuses.map(name => ({ name, count: count(name) })) : grouped(resolved.filter(t => t.assignee_name), t => (t.assignee_name ?? 'Unassigned') + ' · resolved')}/></Panel>
          {isAdmin && <Panel title="Category distribution"><Breakdown data={grouped(tickets, ticket => ticket.category_name)}/></Panel>}
          {isAdmin && <Panel title="Support staff workload"><Breakdown data={staff.map(person => ({ name: person.full_name, count: person.active_count }))}/></Panel>}
        </div>}
        <div className="dashboard-grid">
          {isSupport && <Panel title="Priority tasks"><TicketRows tickets={tickets.filter(ticket => openTicket(ticket) && (overdue(ticket) || ['High','Critical'].includes(ticket.priority))).sort((a, b) => Number(b.priority === 'Critical') - Number(a.priority === 'Critical') || a.resolution_due_at.localeCompare(b.resolution_due_at)).slice(0, 6)}/></Panel>}
          {isSupport && <Panel title="Workload summary"><Breakdown data={grouped(tickets.filter(openTicket), ticket => ticket.priority)}/></Panel>}
          <Panel title="Recent tickets" actions={<Link className="text-link" to="/tickets">View all</Link>}><TicketRows tickets={tickets.slice(0, 6)}/></Panel>
          {!isEmployee && <Panel title="Recent activity"><ActivityRows rows={activity.slice(0, 5)}/></Panel>}
          {isEmployee && <Panel title="Notifications" actions={<Link className="text-link" to="/notifications">View all</Link>}>{notifications.length ? <ol className="activity-list">{notifications.slice(0, 5).map(item => <li key={item.id}><span className="row-icon"><ActivityIcon size={15}/></span><div><Link className="text-link" to={'/tickets/' + item.ticket_id}>{item.title}</Link><p>{item.message}</p><small>{dateLabel(item.created_at)}</small></div></li>)}</ol> : <Empty text="You’re all caught up."/>}</Panel>}
          {isEmployee && <Panel title="Latest ticket status timeline">{tickets[0] ? <EmployeeTimeline ticket={tickets[0]}/> : <Empty text="Submit a ticket to track its progress."/>}</Panel>}
        </div>
      </>
    }}</QueryState>
  </>
}

function EmployeeTimeline({ ticket }: { ticket: Ticket }) {
  const query = useQuery(() => records<{ id: string; new_status: string; created_at: string }>('ticket_status_history', ['ticket_id', ticket.id], 'created_at'), [ticket.id])
  return <QueryState query={query}>{history => <ol className="activity-list">{history.map(item => <li key={item.id}><span className="row-icon"><Clock3 size={15}/></span><div><Badge value={item.new_status}/><p>{dateLabel(item.created_at)} · {ticket.number}</p></div></li>)}</ol>}</QueryState>
}
