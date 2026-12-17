import { blankFilters, filterTickets, TicketFilters } from './TicketFilters'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownUp, ArrowUpRight, CalendarDays, Circle, CircleCheck, CircleDashed, Tag, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Columns3, Layers3, List, Lock, Plus, UsersRound, Ticket as TicketIcon } from 'lucide-react'
import { assignedTo, assigneeLabel, roles, allowedTransitions, canEditTicket, openTicket, overdue, priorityLabel, priorityRank, statusLabel, statuses, workflowStatus, workflowStatuses, type Profile, type Role, type Settings, type Status, type Ticket } from '../../lib/service-desk'
import { dateLabel, resolutionDueLabel, shortDayLabel } from '../../lib/dates'
import { records, rpc, single, ticketRoutingOptions } from '../../services/workspace'
import { startsWork, TransitionFields } from './TransitionFields'
import { TicketPriority } from './TicketPriority'
import { TicketAssignees } from '../../components/TicketAssignees'
import { StatCards } from '../../components/Overview'
import { AvailabilityAvatar } from '../../components/AvailabilityAvatar'
import { Modal } from '../../components/Modal'
import { queueLabels, ticketsForQueue, type Queue } from '../../lib/ticket-queues'
import { ActionFeedback, Badge, Empty, Panel, PriorityIcon, QueryState, Title } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'

const columns = [
  ['number','Ticket ID'], ['subject','Subject'], ['requester_name','Requester'], ['category_name','Category'], ['space_name','Space'],
  ['priority','Priority'], ['assignee_name','Assigned staff'], ['status','Status'], ['created_at','Date submitted'], ['updated_at','Last updated'],
] as const
const staffColumns = [...columns.slice(0, 9), ['resolution_due_at', 'Due Date'] as const, ...columns.slice(9)]
export const staffStatusLabel = (status: Status) => statusLabel(status).toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase())
const ticketTiming = (ticket: Ticket) => overdue(ticket) ? 'Overdue' :
  openTicket(ticket) && Date.parse(ticket.resolution_due_at) - Date.now() < 86400000 ? 'Due soon' : undefined

export function Tickets({ profile, createTicket }: { profile: Profile; createTicket?: () => void }) {
  const [params,setParams] = useSearchParams()
  const query = useQuery(async()=>{
    const [tickets,settings,people] = await Promise.all([
      records<Ticket>('tickets',undefined,'created_at'),single<Settings>('system_settings','id',true),
      profile.role === 'admin' ? ticketRoutingOptions().then(options => options.people.sort((a, b) => a.full_name.localeCompare(b.full_name))) : Promise.resolve([]),
    ])
    return { tickets: tickets.filter(ticket => ticket.kind === 'individual'),settings, people }
  },[profile.id, profile.role], true)
  const requested = params.get('queue')
  const queue = requested && Object.hasOwn(queueLabels, requested) ? requested as Queue : null
  const memberId = params.get('member') ?? ''
  function setQueueParam(key: 'member' | 'queue', value: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  }
  return <>
    <Title title={profile.role === 'staff' ? 'My Tickets' : 'Individual Ticket'} description="Track, prioritize, and manage support requests." actions={createTicket && <button type="button" className="button primary" onClick={createTicket}><Plus size={18}/> New task</button>}/>
    <QueryState query={query}>{({ tickets, settings, people }) => <TicketQueue profile={profile} tickets={tickets} settings={settings}
      createTicket={createTicket} queue={queue} clearQueue={() => setQueueParam('queue', '')}
      members={profile.role === 'admin' ? { people, selected: people.some(person => person.id === memberId) ? memberId : '', select: id => setQueueParam('member', id) } : undefined}/>}</QueryState>
  </>
}

type MemberSelection = { people: Profile[]; selected: string; select: (id: string) => void }

function MemberStrip({ members, tickets }: { members: MemberSelection; tickets: Ticket[] }) {
  return <Panel title="Members" className="individual-members">
    <div className="individual-member-strip" role="group" aria-label="Filter Individual Ticket by member">
      <button type="button" className="individual-member" aria-pressed={!members.selected} onClick={() => members.select('')}>
        <span className="avatar" aria-hidden="true"><UsersRound size={16}/></span>
        <span className="individual-member-label"><strong>All Members</strong><small>Combined queue</small></span>
        <span className="individual-member-count" aria-label={tickets.length + ' tickets'}>{tickets.length}</span>
      </button>
      {members.people.map(person => {
        const count = tickets.filter(ticket => assignedTo(ticket, person.id)).length
        return <button key={person.id} type="button" className="individual-member" aria-pressed={members.selected === person.id} onClick={() => members.select(person.id)}>
          <AvailabilityAvatar id={person.id} name={person.full_name} photo={person.avatar_url} mini/>
          <span className="individual-member-label"><strong title={person.full_name}>{person.full_name}</strong><small>{roles[person.role]}</small></span>
          <span className="individual-member-count" aria-label={count + ' tickets'}>{count}</span>
        </button>
      })}
    </div>
  </Panel>
}

function ViewOnly({ ticket, inspect }: { ticket: Ticket; inspect: (ticket: Ticket) => void }) {
  return <button type="button" className="button secondary" title="Inspect ticket without editing"
    aria-label={'View only: ' + ticket.number} onClick={() => inspect(ticket)}><Lock size={13}/> View only</button>
}

export function TicketQueue({ profile, tickets, settings = null, queue = null, clearQueue, teamQueue = false, teamGroupId, inspect, createTicket, members }: {
  profile: Profile; tickets: Ticket[]; settings?: Settings | null
  queue?: Queue | null; clearQueue?: () => void; teamQueue?: boolean
  teamGroupId?: string; inspect?: (ticket: Ticket) => void; createTicket?: () => void; members?: MemberSelection
}) {
  const [localFilters, setFilters] = useState(blankFilters)
  const memberId = members?.selected
  const filters = memberId === undefined ? localFilters : { ...localFilters, assigned: memberId }
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<typeof staffColumns[number][0]>('created_at')
  const [descending, setDescending] = useState(true)
  const [view,setView] = useState<'table'|'kanban'>(()=>localStorage.getItem('exceed.ticket-view')==='kanban'?'kanban':'table')
  const [selected,setSelected] = useState<string[]>([])
  const [moving,setMoving] = useState<{ ticket:Ticket; status:Status }>()
  const action = useAction()
  useEffect(() => { setPage(0); setSelected([]) }, [memberId])
  const memberTickets = memberId ? tickets.filter(ticket => assignedTo(ticket, memberId)) : tickets
  const canSelect = profile.role === 'admin' && !teamQueue
  const tableColumns = (canSelect ? columns : staffColumns).filter(([key]) => teamQueue || key !== 'space_name')
  const filtered = filterTickets(ticketsForQueue(tickets, queue), filters, !canSelect).sort((a, b) => {
    const result = sort === 'priority' ? priorityRank(a.priority) - priorityRank(b.priority)
      : sort === 'status' ? statuses.indexOf(a.status) - statuses.indexOf(b.status)
        : sort === 'assignee_name' ? assigneeLabel(a).localeCompare(assigneeLabel(b))
        : (a[sort] ?? '').localeCompare(b[sort] ?? '', 'en', { numeric: true })
    return descending ? -result : result
  })
  const pages = Math.max(1, Math.ceil(filtered.length / 10))
  const current = Math.min(page, pages - 1)
  const visible = filtered.slice(current * 10, current * 10 + 10)
  function saveMove(move: { ticket: Ticket; status: Status }, details?: FormData) {
    void action.run(async () => {
      await rpc('change_ticket_status', {
        p_ticket: move.ticket.id, p_status: move.status,
        p_remarks: details?.get('remarks'), p_resolution: details?.get('resolution'), p_actions: details?.get('actions'),
        ...(teamQueue ? { p_team_group: teamGroupId ?? null } : {}),
      })
      setMoving(undefined)
    }, 'Ticket status updated.')
  }
  function startMove(move: { ticket: Ticket; status: Status }) {
    if (action.pending || !canEditTicket(move.ticket, profile) || !settings ||
        !allowedTransitions(move.ticket, profile.role).includes(move.status)) return
    if (startsWork(move.ticket.status, move.status)) saveMove(move)
    else setMoving(move)
  }
  return <>
    {!teamQueue && <StatCards items={[
          {label:'Accessible Tickets',value:memberTickets.length,note:'Within your access scope',icon:TicketIcon},
          {label:'To Do',value:memberTickets.filter(ticket=>ticket.status==='Open').length,note:'Ready for assigned staff',icon:ClipboardList},
          {label:'In Progress',value:memberTickets.filter(ticket=>ticket.status==='Assigned').length,note:'Currently being handled',icon:Layers3,tone:'violet'},
          {label:'Overdue',value:memberTickets.filter(overdue).length,note:'Past resolution deadline',icon:CircleAlert,tone:'amber'},
          {label:'Completed',value:memberTickets.filter(ticket=>!openTicket(ticket)).length,note:'Resolved or closed tickets',icon:CircleCheck,tone:'green'},
        ]}/>}
        {members && <MemberStrip members={members} tickets={ticketsForQueue(tickets, queue)}/>}
        <Panel className="ticket-queue" title="Ticket queue" actions={<div className="segmented queue-actions" role="group" aria-label="Ticket view">
          {(['table','kanban'] as const).map(mode=><button key={mode} type="button" aria-pressed={view===mode} onClick={()=>{setView(mode);localStorage.setItem('exceed.ticket-view',mode)}}>{mode==='table'?<List size={15}/>:<Columns3 size={15}/>} {mode==='table'?'Table':'Kanban'}</button>)}
        </div>}>
        {queue && <div className="queue-scope"><span>{queueLabels[queue]} queue</span><button type="button" className="button secondary" onClick={()=>{clearQueue?.();setPage(0)}}>Show all tickets</button></div>}
        <TicketFilters tickets={tickets} filters={filters} queue compact={!canSelect} onChange={value => {
          setFilters(value)
          if (members && value.assigned !== memberId) members.select(value.assigned)
          setPage(0)
        }}/>
        {canSelect&&selected.length>0&&<div className="selection-bar"><span>{selected.length} selected</span><button className="button secondary" onClick={()=>action.run(async()=>{
          await navigator.clipboard.writeText(tickets.filter(ticket=>selected.includes(ticket.id)).map(ticket=>ticket.number).join('\n'))
        },'Ticket references copied.')}>Copy references</button><button className="button secondary" onClick={()=>setSelected([])}>Clear selection</button></div>}
        {!moving && <div className="px-4"><ActionFeedback action={action}/></div>}
        {view==='kanban'? <Kanban tickets={filtered} onMove={startMove} role={profile.role} settings={settings} viewerId={profile.id}
          teamQueue={teamQueue} inspect={inspect} createTicket={profile.role === 'admin' ? createTicket : undefined}/> : <>
        {filtered.length ? <div className="table-scroll"><table className={canSelect ? undefined : 'staff-queue-table'}>
          <thead><tr>{canSelect&&<th><input type="checkbox" aria-label="Select all tickets on this page" checked={visible.length>0&&visible.every(ticket=>selected.includes(ticket.id))} onChange={event=>setSelected(previous=>event.target.checked?[...new Set([...previous,...visible.map(ticket=>ticket.id)])]:previous.filter(id=>!visible.some(ticket=>ticket.id===id)))}/></th>}{tableColumns.map(([key, label]) => <th key={key} aria-sort={key === 'assignee_name' ? undefined : sort === key ? descending ? 'descending' : 'ascending' : 'none'}>{key === 'assignee_name' ? label : <button onClick={() => { setDescending(sort === key ? !descending : false); setSort(key); setPage(0) }}>{label}<ArrowDownUp size={12}/></button>}</th>)}<th>Actions</th></tr></thead>
          <tbody>{visible.map(ticket => {
            const timing = ticketTiming(ticket)
            const canEdit = canEditTicket(ticket, profile)
            return <tr key={ticket.id} data-status={workflowStatus(ticket.status)} data-timing={timing}>{canSelect&&<td><input type="checkbox" aria-label={'Select '+ticket.number} checked={selected.includes(ticket.id)} onChange={event=>setSelected(previous=>event.target.checked?[...previous,ticket.id]:previous.filter(id=>id!==ticket.id))}/></td>}{tableColumns.map(([key]) => <td key={key} data-column={key}>
              {key === 'status' ? <Badge value={ticket.status} label={canSelect ? undefined : staffStatusLabel(ticket.status)}/> :
                key === 'priority' ? profile.role === 'admin' ? <TicketPriority ticket={ticket}/> : <Badge value={ticket.priority}/> :
                key === 'resolution_due_at' ? <><time dateTime={ticket[key]}>{resolutionDueLabel(ticket)}</time>{timing && <Badge value={timing}/>}</> :
                key === 'created_at' || key === 'updated_at' ? dateLabel(ticket[key]) :
                key === 'number' ? canEdit ? <Link className="text-link font-semibold" to={'/tickets/' + ticket.id}>{ticket.number}</Link> : ticket.number :
                key === 'assignee_name' ? <TicketAssignees ticket={ticket}/> :
                key === 'subject' && !canSelect ? <><strong>{ticket.subject}</strong><small className="staff-queue-preview">{ticket.description}</small></> :
                ticket[key] ?? '—'}
            </td>)}<td>{canEdit ? <Link className="button secondary icon-button" aria-label={'Open '+ticket.number} to={'/tickets/' + ticket.id}><ArrowUpRight size={15}/></Link>
              : inspect && <ViewOnly ticket={ticket} inspect={inspect}/>}</td></tr>
          })}</tbody>
        </table></div> : <Empty text="No tickets match these filters."/>}
        <div className="pagination"><span>{filtered.length} tickets · Page {current + 1} of {pages}</span><div>
          <button className="button secondary icon-button" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={17}/></button>
          <button className="button secondary icon-button" aria-label="Next page" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight size={17}/></button>
        </div></div>
        </>}
      </Panel>
    {moving&&<Modal title={'Move to '+statusLabel(moving.status)} close={()=>setMoving(undefined)} pending={action.pending}><form className="form-stack p-5" onSubmit={event=>{
      event.preventDefault()
      if (action.pending || !canEditTicket(moving.ticket, profile)) return
      saveMove(moving, new FormData(event.currentTarget))
    }}><p>{moving.ticket.number} · {moving.ticket.subject}</p>
      <TransitionFields from={moving.ticket.status} status={moving.status}/><ActionFeedback action={action}/>
      <div className="flex gap-2"><button className="button primary" disabled={action.pending}>Confirm move</button><button className="button secondary" type="button" disabled={action.pending} onClick={()=>setMoving(undefined)}>Cancel</button></div>
    </form></Modal>}
  </>
}

export function Kanban({ tickets, role, settings, onMove, staffBoard = false, teamQueue = false, viewerId, inspect, createTicket }: {
  tickets: Ticket[]; role: Role; settings: Settings | null; staffBoard?: boolean; teamQueue?: boolean; viewerId: string
  inspect?: (ticket: Ticket) => void; createTicket?: () => void; onMove: (move: { ticket: Ticket; status: Status }) => void
}) {
  const dragging = useRef<Ticket>(undefined)
  const [over,setOver] = useState<Status>()
  const viewer = { id: viewerId, role }
  const transitions = (ticket:Ticket) => settings && canEditTicket(ticket, viewer) ? allowedTransitions(ticket, role) : []
  const columnLabel = (role === 'staff' || teamQueue) && !staffBoard ? staffStatusLabel : statusLabel
  const boardClass = staffBoard ? 'staff-kanban' : role === 'staff' || teamQueue ? 'staff-queue-kanban' : ''
  return <div className={'kanban-scroll ' + boardClass} tabIndex={0} role="region" aria-label="Scrollable ticket board" onDragOver={event => {
    if (!dragging.current) return
    const board = event.currentTarget
    const bounds = board.getBoundingClientRect()
    if (event.clientX < bounds.left + 42) board.scrollLeft -= 16
    else if (event.clientX > bounds.right - 42) board.scrollLeft += 16
  }}><div className="kanban-board">
    {workflowStatuses.map(status=>{
      const group=tickets.filter(ticket=>workflowStatus(ticket.status)===status)
      function destination(ticket: Ticket) {
        return workflowStatus(ticket.status) !== status ? transitions(ticket).find(next => workflowStatus(next) === status) : undefined
      }
      const LaneIcon = status === 'Open' ? CircleDashed : status === 'Resolved' ? CircleCheck : Circle
      return <section key={status} data-status={status} aria-label={columnLabel(status)+' tickets'} className={'kanban-column '+(over===status?'drop-active':'')} onDragOver={event=>{
        if (!dragging.current || !destination(dragging.current)) { setOver(undefined); return }
        event.preventDefault();event.dataTransfer.dropEffect='move';setOver(status)
      }} onDragLeave={event => {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom) {
          setOver(previous => previous === status ? undefined : previous)
        }
      }} onDrop={event=>{
        const ticket = dragging.current
        const next = ticket && destination(ticket)
        if (!ticket || !next) return
        event.preventDefault();dragging.current = undefined;setOver(undefined);onMove({ticket,status:next})
      }}>
        <header><h3 className="kanban-status"><LaneIcon size={14} aria-hidden="true"/>{columnLabel(status)}</h3><span className="kanban-count" aria-label={group.length + ' tickets'}>{group.length}</span></header>
        <div className="kanban-lane-scroll" tabIndex={group.length ? 0 : undefined} role="region" aria-label={columnLabel(status) + ' cards'}>
          {group.map(ticket=>{
            const days=Math.max(0,Math.floor((Date.now()-Date.parse(ticket.created_at))/86400000))
            const timing = ticketTiming(ticket)
            const allowedMoves = transitions(ticket)
            const canEdit = canEditTicket(ticket, viewer)
            return <article key={ticket.id} className="kanban-card" draggable={allowedMoves.length > 0} onDragStart={event=>{
              if (!allowedMoves.length) { event.preventDefault(); return }
              event.dataTransfer.setData('text/plain',ticket.id);event.dataTransfer.effectAllowed='move';dragging.current = ticket
            }} onDragEnd={()=>{dragging.current = undefined;setOver(undefined)}}>
              {canEdit ? <Link className="kanban-card-title" to={'/tickets/'+ticket.id}><strong title={ticket.subject}>{ticket.subject}</strong><small title={ticket.number}>{ticket.number}</small></Link>
                : <div className="kanban-card-title"><strong title={ticket.subject}>{ticket.subject}</strong><small title={ticket.number}>{ticket.number}</small></div>}
              <div className="kanban-card-people"><TicketAssignees ticket={ticket}/><small className="kanban-age">{days===0?'Today':days+'d old'}</small></div>
              <div className="kanban-card-badges">
                <time className="kanban-due" dateTime={ticket.resolution_due_at} title={'Due ' + resolutionDueLabel(ticket)} aria-label={'Due ' + resolutionDueLabel(ticket)}>
                  <CalendarDays size={14} aria-hidden="true"/><span>{shortDayLabel(ticket.resolution_due_at)}</span>
                </time>
                {ticket.priority && <span className="kanban-card-priority" role="img" aria-label={priorityLabel(ticket.priority) + ' priority'} title={priorityLabel(ticket.priority)}><PriorityIcon value={ticket.priority}/></span>}
                {timing && <Badge value={timing}/>}
              </div>
              {!!ticket.tags?.length && <ul className="kanban-tags" aria-label="Tags">{ticket.tags.map(tag => <li key={tag} title={tag}><Tag size={12} aria-hidden="true"/><span>{tag}</span></li>)}</ul>}
              {staffBoard && <div className="staff-kanban-meta">
                <time dateTime={ticket.created_at} title={'Submitted ' + dateLabel(ticket.created_at)}>Submitted {dateLabel(ticket.created_at)}</time>
              </div>}
              {!canEdit && inspect && <div className="mt-2"><ViewOnly ticket={ticket} inspect={inspect}/></div>}
              {role === 'admin' && allowedMoves.length>0&&<select aria-label={'Move '+ticket.number+' to status'} value="" onChange={event=>onMove({ticket,status:event.target.value as Status})}><option value="">Move to…</option>{allowedMoves.map(next=><option key={next} value={next}>{columnLabel(next)}</option>)}</select>}
            </article>
          })}
        </div>
        {status === 'Open' && role === 'admin' && createTicket && <footer className="kanban-lane-actions">
          <button type="button" onClick={createTicket}><Plus size={16} aria-hidden="true"/> Add task</button>
        </footer>}
      </section>
    })}
  </div></div>
}
