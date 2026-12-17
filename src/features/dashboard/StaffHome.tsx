import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Clock3, Hourglass, Inbox, Plus } from 'lucide-react'
import { Badge, Empty, Panel, QueryState } from '../../components/ui'
import { NotificationItems, type useNotifications } from '../notifications/Notifications'
import { useQuery } from '../../lib/async-state'
import { dateLabel, resolutionDueLabel, manilaDay } from '../../lib/dates'
import { openTicket, overdue, workflowStatus, workflowStatuses, type Activity, type Profile, type Ticket } from '../../lib/service-desk'
import { records } from '../../services/workspace'
import './staff-home.css'

const statusBadges = {
  Open: { label: 'To Do', value: 'Low' },
  Assigned: { label: 'In Progress', value: 'Medium' },
  'In Progress': { label: 'For Review', value: 'Medium' },
  'On Hold': { label: 'For Revision', value: 'High' },
  Resolved: { label: 'Complete', value: 'Resolved' },
} satisfies Record<typeof workflowStatuses[number], { label: string; value: string }>

const metrics = [
  { key: 'all', status: null, label: 'All Tickets', subtitle: 'Total assigned tickets', icon: Inbox },
  { key: 'to-do', status: 'Open', label: statusBadges.Open.label, subtitle: 'Tickets waiting to be started', icon: Clock3 },
  { key: 'revision', status: 'On Hold', label: statusBadges['On Hold'].label, subtitle: 'Tickets returned for updates', icon: CircleAlert },
  { key: 'review', status: 'In Progress', label: statusBadges['In Progress'].label, subtitle: 'Pending admin or supervisor sign-off', icon: Hourglass },
  { key: 'complete', status: 'Resolved', label: statusBadges.Resolved.label, subtitle: 'Finished and resolved tickets', icon: CheckCircle2 },
] as const

type Metric = typeof metrics[number]['key']

const dueFirst = (a: Ticket, b: Ticket) => a.resolution_due_at.localeCompare(b.resolution_due_at)
const fullDate = new Intl.DateTimeFormat('en-PH', { dateStyle: 'full', timeZone: 'Asia/Manila' })

export function StaffHome({ profile, notifications }: { profile: Profile; notifications: ReturnType<typeof useNotifications> }) {
  const [active, setActive] = useState<Metric | null>(null)
  const [page, setPage] = useState(0)
  const query = useQuery(async () => {
    const [tickets, activity] = await Promise.all([
      records<Ticket>('tickets', undefined, 'created_at'),
      records<Activity>('activity_logs', undefined, 'created_at'),
    ])
    return { tickets, activity }
  }, [profile.id])
  const assignedTickets = query.data?.tickets
  const cards = assignedTickets && metrics.map(metric => ({
    ...metric,
    tickets: metric.status === null ? assignedTickets
      : assignedTickets.filter(ticket => workflowStatus(ticket.status) === metric.status),
  }))
  const selected = cards?.find(card => card.key === active)

  function selectMetric(metric: Metric | null) {
    setActive(metric)
    setPage(0)
  }

  return <div className="staff-home">
    <header className="staff-home-header panel">
      <div>
        <div className="staff-home-date"><CalendarDays size={16} aria-hidden="true"/><time dateTime={manilaDay(new Date())}>{fullDate.format(new Date())}</time><span className="staff-home-role">Staff</span></div>
        <h1>Welcome back, {profile.full_name.trim().split(/\s+/)[0]}!</h1>
        <p>Here’s your work overview for today.</p>
      </div>
      <div className="staff-home-create">
        <button type="button" className="button primary" disabled aria-describedby="staff-create-access"><Plus size={17}/> Create Ticket</button>
        <small id="staff-create-access">An administrator can create a ticket for you.</small>
      </div>
      {cards && <div className="staff-home-metrics" role="group" aria-label="Ticket quick filters">
        {cards.map(({ key, label, subtitle, icon: Icon, tickets }) => (
          <button type="button" className="panel staff-home-metric" key={key} data-metric={key}
            aria-pressed={(active ?? 'all') === key} aria-controls="staff-ticket-list" onClick={() => selectMetric(key === 'all' ? null : key)}>
            <span className="staff-metric-icon"><Icon size={17} aria-hidden="true"/></span>
            <span className="staff-metric-label">{label}</span>
            <strong>{tickets.length}</strong>
            <small>{subtitle}</small>
          </button>
        ))}
      </div>}
    </header>
    <QueryState query={query}>{({ tickets, activity }) => <>
      <MyTickets tickets={selected?.tickets ?? tickets} hasTickets={tickets.length > 0}
        active={active} clearMetric={() => selectMetric(null)} page={page} setPage={setPage}/>
      <div className="staff-home-secondary">
        <Deadlines tickets={tickets}/>
        <PersonalActivity tickets={tickets} activity={activity}/>
        <Panel title="Inbox activity" actions={<Link className="text-link" to="/inbox">Open Inbox</Link>}>
          <QueryState query={notifications}>{items => <NotificationItems items={items} reload={notifications.reload} compact/>}</QueryState>
        </Panel>
      </div>
    </>}</QueryState>
  </div>
}

const ticketsPerPage = 8

function MyTickets({ tickets, hasTickets, active, clearMetric, page, setPage }: {
  tickets: Ticket[]; hasTickets: boolean; active: Metric | null; clearMetric: () => void; page: number; setPage: (page: number) => void
}) {
  const rows = [...tickets].sort(dueFirst)
  const pageCount = Math.max(1, Math.ceil(rows.length / ticketsPerPage))
  const currentPage = Math.min(page, pageCount - 1)
  const visible = rows.slice(currentPage * ticketsPerPage, (currentPage + 1) * ticketsPerPage)

  return <div className="staff-ticket-module" id="staff-ticket-list"><Panel title="My Tickets" actions={<div className="staff-ticket-actions">
      {active && <button type="button" className="text-link" onClick={clearMetric}>Clear quick filter</button>}
      <Link className="text-link" to="/tickets">Open ticket list <ArrowUpRight size={15}/></Link>
    </div>}>
    <div className="staff-ticket-layout">
    {visible.length ? <div className="table-scroll"><table className="staff-home-table">
      <colgroup><col className="staff-ticket-column"/><col className="staff-priority-column"/><col/><col/><col/></colgroup>
      <thead><tr><th scope="col">Ticket</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Due Date</th><th scope="col">Created</th></tr></thead>
      <tbody>{visible.map(ticket => {
        const description = ticket.description.trim().replace(/\s+/g, ' ')
        const badge = statusBadges[workflowStatus(ticket.status)]
        return <tr key={ticket.id}>
          <td><Link className="ticket-table-link" to={'/tickets/' + ticket.id}>{ticket.subject}<small>{ticket.number}</small></Link>
            <p className="staff-ticket-preview">{description.length > 80 ? description.slice(0, 79).trimEnd() + '?' : description}</p></td>
          <td><Badge value={ticket.priority}/></td>
          <td><Badge value={badge.value} label={badge.label}/></td>
          <td><time dateTime={ticket.resolution_due_at}>{resolutionDueLabel(ticket)}</time>{overdue(ticket) && <div><Badge value="Overdue"/></div>}</td>
          <td><time dateTime={ticket.created_at}>{dateLabel(ticket.created_at)}</time></td>
        </tr>
      })}</tbody>
    </table></div> : <Empty text={hasTickets ? 'No tickets match this quick filter.' : 'You have no assigned tickets yet.'}/>}
    {pageCount > 1 && <div className="pagination"><span>{rows.length} tickets{' \u00B7 '}Page {currentPage + 1} of {pageCount}</span><div>
      <button type="button" className="button secondary icon-button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17}/></button>
      <button type="button" className="button secondary icon-button" aria-label="Next page" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17}/></button>
    </div></div>}
    </div>
  </Panel></div>
}

function Deadlines({ tickets }: { tickets: Ticket[] }) {
  const now = Date.now()
  const today = manilaDay(new Date(now))
  const tomorrow = manilaDay(new Date(now + 86400000))
  const groups = [
    { label: 'Overdue', tickets: [] as Ticket[] },
    { label: 'Due today', tickets: [] as Ticket[] },
    { label: 'Due tomorrow', tickets: [] as Ticket[] },
    { label: 'Upcoming', tickets: [] as Ticket[] },
  ]
  for (const ticket of tickets.filter(openTicket).sort(dueFirst)) {
    const day = manilaDay(ticket.resolution_due_at)
    const group = Date.parse(ticket.resolution_due_at) < now ? 0 : day === today ? 1 : day === tomorrow ? 2 : 3
    groups[group].tickets.push(ticket)
  }
  return <Panel title="Deadlines">
    <div className="staff-home-deadlines">{groups.map(group => <section key={group.label}>
      <h3>{group.label === 'Overdue' ? <Badge value="Overdue"/> : group.label}<span>{group.tickets.length}</span></h3>
      {group.tickets.length ? <ul>{group.tickets.map(ticket => <li key={ticket.id}>
        <Link className="text-link" to={'/tickets/'+ticket.id}>{ticket.subject}</Link><time dateTime={ticket.resolution_due_at}>{resolutionDueLabel(ticket)}</time>
      </li>)}</ul> : <p>No tickets</p>}
    </section>)}</div>
  </Panel>
}

function PersonalActivity({ tickets, activity }: { tickets: Ticket[]; activity: Activity[] }) {
  const byId = new Map(tickets.map(ticket => [ticket.id, ticket]))
  const rows = activity.filter(row => row.ticket_id && byId.has(row.ticket_id)).slice(0, 8)
  return <Panel title="Personal activity">
    {rows.length ? <ol className="staff-home-timeline">{rows.map(row => {
      const ticket = byId.get(row.ticket_id!)!
      return <li key={row.id}>
        <strong>{row.action}</strong><Link className="text-link" aria-label={ticket.number+' '+ticket.subject} to={'/tickets/'+ticket.id}>{ticket.number}</Link>
        {row.details && <p>{row.details}</p>}
        <small>{row.actor_name} · <time dateTime={row.created_at}>{dateLabel(row.created_at)}</time></small>
      </li>
    })}</ol> : <Empty text="Activity on your assigned tickets will appear here."/>}
  </Panel>
}
