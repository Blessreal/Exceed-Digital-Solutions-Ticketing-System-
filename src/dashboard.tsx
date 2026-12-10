import { useState } from 'react'
import { averageResolution, Distribution, manilaDay, VolumeChart } from './analytics'
import { demoData } from './demo'
import { Link } from 'react-router-dom'
import { Activity as ActivityIcon, ArrowUpRight, CheckCircle2, CircleAlert, Clock3, ChevronRight, Headset, Layers3, ListTodo, Plus, Ticket as TicketIcon } from 'lucide-react'
import { dateLabel, openTicket, overdue, records, responseOverdue, rpc, type Activity, type Notification, type Profile, type Staff, type Ticket } from './data'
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
    <span className="min-w-0 flex-1"><strong>{ticket.subject}</strong><small>{ticket.number} · Submitted {dateLabel(ticket.created_at)}</small><small>Updated {dateLabel(ticket.updated_at)}</small></span>
    <span className="flex flex-wrap justify-end gap-1"><Badge value={ticket.priority}/><Badge value={ticket.status}/></span><ArrowUpRight size={15} className="hidden text-slate-400 sm:block"/>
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


export function Avatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()
  return <span className="avatar" aria-hidden="true">{initials}</span>
}

export function StatCards({ items }: { items: { label: string; value: string | number; note: string; icon: typeof TicketIcon; tone?: string }[] }) {
  return <div className="metrics command-metrics" style={{ '--metric-count': items.length } as React.CSSProperties}>
    {items.map(({ label,value,note,icon: Icon,tone='blue' })=><article className="metric panel" key={label}>
      <div className="metric-top"><span>{label}</span><span className={'metric-icon tone-'+tone}><Icon size={17}/></span></div>
      <strong>{value}</strong><small>{note}</small>
    </article>)}
  </div>
}

function PriorityQueue({ tickets }: { tickets: Ticket[] }) {
  const urgent = tickets.filter(ticket=>openTicket(ticket)&&(overdue(ticket)||responseOverdue(ticket)||['High','Critical'].includes(ticket.priority))).sort((a,b)=>
    Number(b.priority==='Critical')-Number(a.priority==='Critical') || a.resolution_due_at.localeCompare(b.resolution_due_at))
  return <Panel title="Priority queue" actions={<Link className="text-link" to="/tickets?queue=priority">View queue <ChevronRight size={14}/></Link>}>
    {urgent.length ? <ul className="priority-list">{urgent.slice(0,4).map(ticket=><li key={ticket.id}>
      <Link to={'/tickets/'+ticket.id}><span className={'urgency-icon ' +(overdue(ticket)?'overdue':'')}><CircleAlert size={17}/></span>
        <span className="priority-item"><strong>{ticket.subject}</strong><small>{ticket.number} · {overdue(ticket)?'Overdue': 'Due '+dateLabel(ticket.resolution_due_at)}</small></span>
        <Badge value={ticket.priority}/></Link>
    </li>)}</ul> : <Empty text="No urgent tickets in your queue."/>}
  </Panel>
}

function teamMetrics(tickets:Ticket[],staff:Staff[]) {
  const groups = new Map(staff.map(person=>[person.id,{ name:person.full_name, active:person.active_count, resolved:0 }]))
  const supplied = new Set(groups.keys())
  for (const ticket of tickets) {
    if (!ticket.assignee_id || !ticket.assignee_name) continue
    const person = groups.get(ticket.assignee_id) ?? { name:ticket.assignee_name, active:0, resolved:0 }
    if (ticket.resolved_at) person.resolved++
    if (!supplied.has(ticket.assignee_id) && openTicket(ticket)) person.active++
    groups.set(ticket.assignee_id,person)
  }
  return [...groups].map(([id,person])=>({id,...person})).sort((a,b)=>b.active-a.active || a.name.localeCompare(b.name))
}

function TeamRows({ tickets, staff }: { tickets: Ticket[]; staff: Staff[] }) {
  const people = teamMetrics(tickets,staff)
  const max = Math.max(1,...people.map(person=>person.active))
  return people.length ? <div className="team-list">
    {people.map(person=><div className="team-row" key={person.id}>
      <Avatar name={person.name}/><div><strong>{person.name}</strong><small>{person.active} active · {person.resolved} resolved</small></div>
      <progress value={person.active} max={max} aria-label={person.name + ' active workload'}/>
    </div>)}
  </div> : <Empty text="No staff assignments in this scope."/>
}

function TeamPerformance({ tickets }: { tickets:Ticket[] }) {
  const people=teamMetrics(tickets,[])
  return people.length?<div className="table-scroll"><table><thead><tr><th>Staff</th><th>Active</th><th>Resolved</th><th>Avg. resolution</th></tr></thead><tbody>
    {people.map(person=><tr key={person.id}><td><span className="flex items-center gap-2"><Avatar name={person.name}/>{person.name}</span></td><td>{person.active}</td><td>{person.resolved}</td><td>{averageResolution(tickets.filter(ticket=>ticket.assignee_id===person.id))}</td></tr>)}
  </tbody></table></div>:<Empty text="No staff assignments in the selected dates."/>
}

function RecentTicketTable({ tickets, interactive = false }: { tickets: Ticket[]; interactive?: boolean }) {
  const [search,setSearch] = useState('')
  const rows = tickets.filter(ticket=>(ticket.subject+' '+ticket.number).toLowerCase().includes(search.trim().toLowerCase())).slice(0,6)
  return <Panel title={interactive?'My tickets':'Recent tickets'} actions={<Link to="/tickets" className="text-link">View all tickets <ChevronRight size={14}/></Link>}>
    {interactive && <label className="field px-5 pb-3"><span>Search my tickets</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Ticket ID or subject"/></label>}
    {rows.length ? <div className="table-scroll"><table className="recent-table"><thead><tr>
      <th>Ticket</th><th>Requester</th><th>Priority</th><th>Assigned staff</th><th>Status</th><th>Updated</th><th><span className="sr-only">Actions</span></th>
    </tr></thead><tbody>{rows.map(ticket=><tr key={ticket.id}>
      <td><Link className="ticket-table-link" to={'/tickets/'+ticket.id}>{ticket.subject}<small>{ticket.number}</small></Link></td><td>{ticket.requester_name}</td><td><Badge value={ticket.priority}/></td>
      <td>{ticket.assignee_name ?? 'Unassigned'}</td><td><Badge value={ticket.status}/></td><td>{dateLabel(ticket.updated_at)}</td>
      <td><Link title="Open ticket" aria-label={'Open '+ticket.number} className="button secondary icon-button" to={'/tickets/'+ticket.id}><ArrowUpRight size={15}/></Link></td>
    </tr>)}</tbody></table></div> : <Empty text={search?'No tickets match your search.':'Tickets will appear here when you have requests to review.'}/>}
  </Panel>
}

export function Dashboard({ profile, demo = false }: { profile: Profile; demo?: boolean }) {
  const [from,setFrom] = useState('')
  const [through,setThrough] = useState('')
  const query = useQuery(async () => {
    if (demo) return demoData(profile)
    const [tickets,activity,notifications,staff] = await Promise.all([
      records<Ticket>('tickets',undefined,'created_at'),
      profile.role!=='employee' ? records<Activity>('activity_logs',undefined,'created_at') : Promise.resolve([]),
      profile.role==='employee' ? records<Notification>('notifications',undefined,'created_at') : Promise.resolve([]),
      profile.role==='admin' ? rpc<Staff[]>('staff_workload') : Promise.resolve([]),
    ])
    return { tickets,activity,notifications,staff }
  },[profile.id,profile.role,demo])
  const first = profile.full_name.trim().split(/\s+/)[0]
  const admin = profile.role==='admin'
  const support = profile.role==='support'
  const head = profile.role==='head'
  const employee = profile.role==='employee'
  const title = admin ? 'Good morning, '+first+'.' : support ? 'Your Workspace' : head ? 'Department Overview' : 'Welcome back, '+first+'.'
  return <>
    <Title title={title} description={admin ? 'Here’s what’s happening across your support operations.' : support ? 'Review assignments and focus on the tickets that need you.' : head ? 'Monitor service levels and resolution performance in your department.' : 'Submit requests and follow your support activity in one place.'} actions={!employee && <Link to="/tickets" className="button secondary">View ticket queue <ArrowUpRight size={16}/></Link>}/>
    <QueryState query={query}>{data=>{
      const tickets = head ? data.tickets.filter(ticket=>{
        const day = manilaDay(ticket.created_at)
        return (!from || day>=from) && (!through || day<=through)
      }) : data.tickets
      const active = tickets.filter(openTicket)
      const resolved = tickets.filter(ticket=>ticket.resolved_at)
      const overdueCount = tickets.filter(overdue).length
      const inProgress = tickets.filter(ticket=>ticket.status==='In Progress').length
      const today = manilaDay(new Date())
      const week = Date.now()-7*86400000
      const previousWeek = week-7*86400000
      const submitted = tickets.filter(ticket=>Date.parse(ticket.created_at)>=week).length
      const previous = tickets.filter(ticket=>Date.parse(ticket.created_at)>=previousWeek&&Date.parse(ticket.created_at)<week).length
      const canCompare = tickets.some(ticket=>Date.parse(ticket.created_at)<previousWeek)
      const difference = submitted-previous
      const resolvable = active.find(ticket=>['In Progress','On Hold'].includes(ticket.status))
      const metrics = admin ? [
        {label:'Total Tickets',value:tickets.length,note:canCompare?(difference>0?'+':'')+difference+' submissions vs. prior 7 days':submitted+' submitted in the last 7 days',icon:TicketIcon},
        {label:'Active Tickets',value:active.length,note:active.filter(ticket=>!ticket.assignee_id).length+' waiting for assignment',icon:Layers3,tone:'violet'},
        {label:'Resolved Tickets',value:resolved.length,note:resolved.filter(ticket=>manilaDay(ticket.resolved_at!)===today).length+' resolved today',icon:CheckCircle2,tone:'green'},
        {label:'Overdue Tickets',value:overdueCount,note:'Past resolution deadline',icon:Clock3,tone:'amber'},
      ] : support ? [
        {label:'My Active Workload',value:active.length,note:'Across all active statuses',icon:Layers3},
        {label:'New Assignments',value:tickets.filter(ticket=>ticket.status==='Assigned').length,note:'Waiting for work to start',icon:ListTodo},
        {label:'In Progress',value:inProgress,note:'Currently being handled',icon:ActivityIcon,tone:'violet'},
        {label:'On Hold',value:tickets.filter(ticket=>ticket.status==='On Hold').length,note:'Waiting for follow-up',icon:Clock3,tone:'amber'},
        {label:'Resolved Today',value:resolved.filter(ticket=>manilaDay(ticket.resolved_at!)===today).length,note:'Completed in Manila time',icon:CheckCircle2,tone:'green'},
      ] : head ? [
        {label:'Department Tickets',value:tickets.length,note:'Within the selected dates',icon:TicketIcon},
        {label:'Active Issues',value:active.length,note:'Waiting for resolution',icon:Layers3},
        {label:'Resolution Rate',value:tickets.length?Math.round(resolved.length/tickets.length*100)+'%':'—',note:'Resolved share of tickets',icon:CheckCircle2,tone:'green'},
        {label:'Average Resolution',value:averageResolution(tickets),note:'From submission to resolution',icon:ActivityIcon,tone:'violet'},
        {label:'Overdue Issues',value:overdueCount,note:'Past resolution deadline',icon:Clock3,tone:'amber'},
      ] : [
        {label:'Total Submitted',value:tickets.length,note:'Your requests',icon:TicketIcon},
        {label:'Awaiting Action',value:active.length-inProgress,note:'Open, assigned, or on hold',icon:Clock3,tone:'amber'},
        {label:'In Progress',value:inProgress,note:'Support is working on it',icon:ActivityIcon,tone:'violet'},
        {label:'Resolved',value:resolved.length,note:'Completed requests',icon:CheckCircle2,tone:'green'},
      ]
      return <>
        {head && <div className="date-strip"><label>Submitted from<input type="date" value={from} max={through||undefined} onChange={event=>setFrom(event.target.value)}/></label><label>Submitted through<input type="date" value={through} min={from||undefined} onChange={event=>setThrough(event.target.value)}/></label>{(from||through)&&<button className="button secondary" onClick={()=>{setFrom('');setThrough('')}}>Clear dates</button>}</div>}
        {employee && <section className="request-hero"><span className="metric-icon"><Headset size={22}/></span><div><h2>Need help? We’re here for you.</h2><p>Share the issue with your support team and track it here.</p></div>{!demo&&<Link className="button primary" to="/tickets/new"><Plus size={17}/> Create a Ticket</Link>}</section>}
        {admin && <h2 className="section-eyebrow">Operational overview</h2>}
        <StatCards items={metrics}/>
        {(admin||head) && <div className="analytics-grid"><VolumeChart tickets={tickets} title={head?'Department ticket trends':undefined}/><Distribution tickets={tickets}/></div>}
        {admin && <div className="analytics-grid"><PriorityQueue tickets={tickets}/><Panel title="Support team overview"><TeamRows tickets={tickets} staff={data.staff}/></Panel></div>}
        {admin && <div className="dashboard-stack"><RecentTicketTable tickets={tickets}/><Panel title="Recent activity"><ActivityRows rows={data.activity.slice(0,6)}/></Panel></div>}
        {head && <div className="dashboard-grid">
          <Panel title="Ticket categories"><Breakdown data={grouped(tickets,ticket=>ticket.category_name)}/></Panel>
          <Panel title="Priority distribution"><Breakdown data={grouped(tickets,ticket=>ticket.priority)}/></Panel>
          <Panel title="Department team performance"><TeamPerformance tickets={tickets}/></Panel>
          <Panel title="Resolution performance"><Breakdown data={grouped(resolved,ticket=>ticket.assignee_name ?? 'Unassigned')}/></Panel>
        </div>}
        {support && <><div className="analytics-grid"><PriorityQueue tickets={tickets}/><Panel title="My workload"><Breakdown data={[{name:'Active',count:active.length},{name:'Resolved',count:resolved.length}]}/></Panel></div>
          {!demo&&<div className="quick-actions"><Link to="/tickets" className="button secondary">Open ticket queue</Link>{active[0]&&<Link to={'/tickets/'+active[0].id+'#update-status'} className="button secondary">Update ticket</Link>}{resolvable&&<Link to={'/tickets/'+resolvable.id+'?action=resolve#update-status'} className="button secondary">Add resolution</Link>}{resolved[0]&&<Link to={'/tickets/'+resolved[0].id+'#activity'} className="button secondary">View history</Link>}</div>}
          <div className="dashboard-stack"><RecentTicketTable tickets={tickets} interactive/><Panel title="Today’s activity"><ActivityRows rows={data.activity.filter(row=>manilaDay(row.created_at)===today).slice(0,7)}/></Panel></div></>}
        {employee && <div className="dashboard-grid">
          <Panel title="My recent requests" actions={<Link className="text-link" to="/tickets">View all</Link>}><TicketRows tickets={tickets.slice(0,6)}/></Panel>
          <Panel title="Latest ticket progress">{tickets[0]?demo?<ActivityRows rows={data.activity.filter(row=>row.ticket_id===tickets[0].id)}/>:<EmployeeTimeline ticket={tickets[0]}/>:<Empty text="Submit your first ticket to track its progress here."/>}</Panel>
          <Panel title="Notifications" actions={!demo&&<Link to="/notifications" className="text-link">View all</Link>}>{data.notifications.length ? <ul className="activity-list">{data.notifications.slice(0,4).map(item=><li key={item.id}><span className="row-icon"><ActivityIcon size={15}/></span><div><Link to={'/tickets/'+item.ticket_id} className="text-link">{item.title}</Link><p>{item.message}</p><small>{dateLabel(item.created_at)}</small></div></li>)}</ul> : <Empty text="You’re all caught up."/>}</Panel>
        </div>}
      </>
    }}</QueryState>
  </>
}

function EmployeeTimeline({ ticket }: { ticket: Ticket }) {
  const query = useQuery(() => records<{ id: string; new_status: string; created_at: string }>('ticket_status_history', ['ticket_id', ticket.id], 'created_at'), [ticket.id])
  return <QueryState query={query}>{history => <ol className="activity-list">{history.map(item => <li key={item.id}><span className="row-icon"><Clock3 size={15}/></span><div><Badge value={item.new_status}/><p>{dateLabel(item.created_at)} · {ticket.number}</p></div></li>)}</ol>}</QueryState>
}
