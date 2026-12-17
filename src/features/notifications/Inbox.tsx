import { useDropdownDismiss } from '../../lib/dropdown-dismiss'
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, Circle, CircleCheck, Clock3, Flag, Flame, MessageCircle, RotateCcw, Settings, Target, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AssigneeName, TicketAssignees } from '../../components/TicketAssignees'
import { ActionFeedback, Badge, Empty, QueryState } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { dateLabel, manilaDay, resolutionDueLabel } from '../../lib/dates'
import { overdue, workflowStatus, type Activity, type Notification, type Status, type Ticket } from '../../lib/service-desk'
import { records, rpc } from '../../services/workspace'
import { isInboxArchived, readInboxPreferences, writeInboxPreferences, type InboxPreferences } from './inboxPreferences'
import { type useNotifications } from './Notifications'
import './inbox.css'

const sections = ['Today', 'Yesterday', 'Last 7 Days', 'Earlier This Month'] as const
const dayIndex = (date: string | Date) => Date.parse(manilaDay(date)) / 86400000
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' })
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' })
const filters = { all: 'All', action: 'Action Required', sla: 'SLA Alerts', mentions: 'Mentions' } as const
type InboxFilter = keyof typeof filters

const listFormat = new Intl.ListFormat('en', { type: 'disjunction' })
const statusStyles = {
  Open: { label: 'To Do', tone: 'slate', Icon: Circle },
  Assigned: { label: 'In Progress', tone: 'blue', Icon: Circle },
  'In Progress': { label: 'For Review', tone: 'violet', Icon: Circle },
  'On Hold': { label: 'For Revision', tone: 'amber', Icon: RotateCcw },
  Resolved: { label: 'Complete', tone: 'green', Icon: CircleCheck },
} as const

type TicketEvent = { id: string; ticket_id: string; created_at: string; actor_name: string }
type AssignmentEvent = TicketEvent & { assignee_name: string | null; avatar_url?: string }
type StatusEvent = TicketEvent & { previous_status: Status | null; new_status: Status }
type Comment = TicketEvent & { internal: boolean }
type ThreadEvent =
  | { kind: 'assignment'; event: AssignmentEvent }
  | { kind: 'status'; event: StatusEvent }
  | { kind: 'priority'; event: Activity }
  | { kind: 'comment'; event: Comment }
const eventKey = (item: { ticket_id: string; created_at: string }) => item.ticket_id + '|' + item.created_at

async function loadTicketContext() {
  const [tickets, assignments, history, comments, activity] = await Promise.all([
    records<Ticket>('tickets', undefined, 'id', true),
    records<AssignmentEvent>('ticket_assignments'),
    records<StatusEvent>('ticket_status_history'),
    records<Comment>('ticket_comments'),
    records<Activity>('activity_logs'),
  ])
  const threads = new Map<string, ThreadEvent[]>()
  function append(entry: ThreadEvent) {
    const id = entry.event.ticket_id
    if (!id) return
    const thread = threads.get(id) ?? []
    thread.push(entry)
    threads.set(id, thread)
  }
  assignments.forEach(event => append({ kind: 'assignment', event }))
  history.forEach(event => append({ kind: 'status', event }))
  comments.filter(event => !event.internal).forEach(event => append({ kind: 'comment', event }))
  activity.filter(event => event.action === 'Priority updated').forEach(event => append({ kind: 'priority', event }))
  for (const thread of threads.values()) thread.sort((a, b) => a.event.created_at.localeCompare(b.event.created_at))
  return {
    tickets: new Map(tickets.map(ticket => [ticket.id, ticket])),
    assignments: new Map(assignments.map(event => [eventKey(event), event])),
    history: new Map(history.map(event => [eventKey(event), event])),
    threads,
  }
}

type TicketContext = Awaited<ReturnType<typeof loadTicketContext>>
const isAssignment = (item: Notification) => item.title === 'Ticket assigned' || item.title === 'Ticket reassigned'
const isStatusChange = (item: Notification) => ['Ticket status updated', 'Ticket reopened', 'Ticket resolved', 'Ticket closed'].includes(item.title)
const isSlaAlert = (item: Notification) => item.id.startsWith('deadline:') ||
  ['Resolution deadline overdue', 'Resolution deadline approaching'].includes(item.title)
const rowId = (id: string) => 'inbox-row-' + encodeURIComponent(id)

function snoozeOptions(now: number, deadline?: string) {
  const tomorrow = new Date(now + 86400000)
  const midnight = Date.parse(manilaDay(tomorrow) + 'T00:00:00+08:00')
  return [
    { label: 'Later today', until: Math.min(now + 3 * 3600000, midnight - 60000) },
    { label: 'Tomorrow 9:00 AM', until: Date.parse(manilaDay(tomorrow) + 'T09:00:00+08:00') },
    { label: '2h before deadline', until: deadline ? Date.parse(deadline) - 2 * 3600000 : 0 },
  ]
}

function SlaBadge({ deadline, now }: { deadline: string; now: number }) {
  const delta = Date.parse(deadline) - now
  const late = delta <= 0
  const minutes = Math.floor(Math.abs(delta) / 60000)
  const hours = Math.floor(minutes / 60)
  const remaining = minutes % 60
  const duration = hours ? hours + 'h' + (remaining ? ' ' + remaining + 'm' : '') : minutes ? minutes + 'm' : '<1m'
  const Icon = late ? Flame : Clock3
  return <span className="inbox-sla" data-late={late}><Icon size={13} aria-hidden="true"/>{late ? 'Overdue by ' : 'Due in '}{duration}</span>
}

function StatusIndicator({ status }: { status: Status }) {
  const { tone, label } = statusStyles[workflowStatus(status)]
  return <span className="inbox-inline-status" data-tone={tone}><i aria-hidden="true"/>{label}</span>
}

function ActivityDescription({ item, context }: { item: Notification; context: TicketContext }) {
  if (isAssignment(item)) {
    const assignment = context.assignments.get(eventKey(item))
    return <><UserRound size={14} aria-hidden="true"/><span className="inbox-activity-copy">
      <strong>{assignment?.actor_name ?? 'Service Operations'}</strong> <span className="inbox-assignment-copy">assigned this task to you</span>
    </span></>
  }
  const change = isStatusChange(item) ? context.history.get(eventKey(item)) : undefined
  return <><Target size={14} aria-hidden="true"/><span className="inbox-activity-copy">
    {change?.previous_status ? <><strong>{change.actor_name}</strong> changed status: <StatusIndicator status={change.previous_status}/> <span aria-hidden="true">→</span> <StatusIndicator status={change.new_status}/></>
      : item.title}
  </span></>
}

type RowActions = {
  open: (item: Notification) => void
  archive: (item: Notification) => void
  toggleSnooze: (id: string) => void
  closeSnooze: (id: string) => void
  snooze: (id: string, until: number) => void
}

function ActivityRow({ item, context, now, pending, focused, snoozeOpen, actions }: {
  item: Notification; context: TicketContext; now: number; pending: boolean; focused: boolean; snoozeOpen: boolean; actions: RowActions
}) {
  const dismissSnooze = useDropdownDismiss<HTMLDivElement>(() => actions.closeSnooze(item.id), snoozeOpen)
  const ticket = context.tickets.get(item.ticket_id)
  const status = ticket ? statusStyles[workflowStatus(ticket.status)] : statusStyles.Open
  const { Icon } = status
  const timestamp = new Date(item.created_at)
  const activityCount = context.threads.get(item.ticket_id)?.length ?? 0
  return <li className="inbox-message" data-unread={!item.read_at} data-focused={focused} data-menu-open={snoozeOpen}
    onClick={() => { if (!pending) actions.open(item) }}>
    <button type="button" id={rowId(item.id)} className="inbox-message-open" disabled={pending}
      onClick={event => { event.stopPropagation(); actions.open(item) }}>
      <span className="inbox-task">
        <span className="inbox-row-marker">{!item.read_at && <><i className="inbox-unread-dot" aria-hidden="true"/><span className="sr-only">Unread</span></>}</span>
        <Icon className="inbox-status-icon" data-tone={status.tone} size={17} aria-label={status.label}/>
        <span className="inbox-task-title" title={ticket?.subject}>{ticket?.subject ?? item.message}</span>
      </span>
      <span className="inbox-activity">{ticket && isSlaAlert(item) ? <SlaBadge deadline={ticket.resolution_due_at} now={now}/> : <ActivityDescription item={item} context={context}/>}</span>
    </button>
    <div className="inbox-message-meta">
      {ticket && (ticket.priority === 'Critical' || overdue(ticket)) && <Flag className="inbox-priority-flag" size={14} aria-label="Urgent or overdue"/>}
      {activityCount > 0 && <span className="inbox-thread-count" aria-label={activityCount + ' ticket activity items'}>{activityCount}</span>}
      <div className="inbox-row-actions" onClick={event => event.stopPropagation()}>
        <button type="button" disabled={pending} title="Mark read and archive" aria-label="Mark read and archive" onClick={() => actions.archive(item)}><Check size={15}/></button>
        <div {...dismissSnooze} className="inbox-control">
          <button type="button" disabled={pending} title="Snooze" aria-label="Snooze" aria-expanded={snoozeOpen}
            onClick={() => actions.toggleSnooze(item.id)}><Clock3 size={15}/></button>
          {snoozeOpen && <div className="panel inbox-popover inbox-snooze" role="group" aria-label="Snooze until">
            {snoozeOptions(now, ticket?.resolution_due_at).map(option => <button key={option.label} type="button" disabled={option.until <= now}
              onClick={() => actions.snooze(item.id, option.until)}>{option.label}</button>)}
          </div>}
        </div>
        <button type="button" disabled={pending} title="Open split view" aria-label="Open split view" onClick={() => actions.open(item)}><ArrowUpRight size={15}/></button>
      </div>
      <time dateTime={item.created_at} title={dateLabel(item.created_at)}>{dayIndex(new Date(now)) === dayIndex(timestamp) ? timeFormat.format(timestamp) : dateFormat.format(timestamp)}</time>
    </div>
  </li>
}

function matchesFilter(item: Notification, filter: InboxFilter, ticket?: Ticket) {
  if (filter === 'action') return !item.read_at || isAssignment(item) || ticket?.status === 'On Hold'
  if (filter === 'sla') return isSlaAlert(item)
  if (filter === 'mentions') return isAssignment(item) || item.title === 'New ticket reply'
  return true
}

function MessageList({ items, context, now, pending, focused, snoozeId, actions }: {
  items: Notification[]; context: TicketContext; now: number; pending: boolean; focused?: string; snoozeId?: string; actions: RowActions
}) {
  const today = dayIndex(new Date(now))
  const groups: Notification[][] = sections.map(() => [])
  for (const item of items) {
    const daysAgo = today - dayIndex(item.created_at)
    groups[daysAgo <= 0 ? 0 : daysAgo === 1 ? 1 : daysAgo < 7 ? 2 : 3].push(item)
  }
  const emptySections = sections.filter((_, index) => !groups[index].length)
  return <div className="inbox-feed">
    {!items.length && <Empty text="No activity in this view."/>}
    {sections.map((label, index) => groups[index].length > 0 && <section key={label} className="inbox-section">
      <h2>{label}</h2>
      <ul>{groups[index].map(item => <ActivityRow key={item.id} item={item} context={context}
        now={now} pending={pending} focused={focused === item.id} snoozeOpen={snoozeId === item.id} actions={actions}/>)}</ul>
    </section>)}
    {emptySections.length > 0 && <p className="inbox-section-note">No activity in {listFormat.format(emptySections)}</p>}
  </div>
}

function ThreadDescription({ entry }: { entry: ThreadEvent }) {
  switch (entry.kind) {
    case 'assignment':
      return <><UserRound size={16} aria-hidden="true"/><span><strong>{entry.event.actor_name}</strong> assigned this ticket to {entry.event.assignee_name ? <AssigneeName person={{ name: entry.event.assignee_name, avatar_url: entry.event.avatar_url }}/> : 'staff'}.</span></>
    case 'status':
      return <><Target size={16} aria-hidden="true"/><span><strong>{entry.event.actor_name}</strong>{entry.event.previous_status
        ? <> changed status: <StatusIndicator status={entry.event.previous_status}/> → <StatusIndicator status={entry.event.new_status}/></>
        : <> created this ticket in <StatusIndicator status={entry.event.new_status}/>.</>}</span></>
    case 'priority':
      return <><Flag size={16} className="inbox-priority-flag" aria-hidden="true"/><span><strong>{entry.event.actor_name}</strong> changed priority: {entry.event.details.replaceAll('Critical', 'Urgent')}</span></>
    case 'comment':
      return <><MessageCircle size={16} aria-hidden="true"/><span><strong>{entry.event.actor_name}</strong> added a reply.</span></>
  }
}

function TicketInspector({ ticket }: { ticket: Ticket }) {
  const status = statusStyles[workflowStatus(ticket.status)]
  return <aside className="inbox-inspector" aria-label="Ticket details">
    <div className="inbox-ticket-id">{ticket.number}</div>
    <h2>{ticket.subject}</h2>
    <dl className="inbox-ticket-fields">
      <dt>Status</dt><dd><span className="badge inbox-inspector-status" data-tone={status.tone}>{status.label}</span></dd>
      <dt>Assignees</dt><dd><TicketAssignees ticket={ticket}/></dd>
      <dt>Due Date</dt><dd><time dateTime={ticket.resolution_due_at}>{resolutionDueLabel(ticket)}</time>{overdue(ticket) && <Badge value="Overdue"/>}</dd>
      <dt>Priority</dt><dd><Badge value={ticket.priority}/></dd>
    </dl>
    <section className="inbox-ticket-description"><h3>Description</h3><p>{ticket.description}</p></section>
  </aside>
}

function InboxDetail({ item, context, back }: {
  item: Notification; context: TicketContext; back: () => void
}) {
  const ticket = context.tickets.get(item.ticket_id)
  const status = ticket && statusStyles[workflowStatus(ticket.status)]
  const entries = context.threads.get(item.ticket_id) ?? []
  return <div className="inbox-split">
    <section className="inbox-thread" aria-label="Ticket activity thread">
      <div className="inbox-thread-toolbar">
        <button type="button" className="button secondary icon-button" onClick={back} aria-label="Back to Inbox"><ArrowLeft size={16}/></button>
      </div>
      <div className="inbox-thread-content">
        <nav aria-label="Ticket breadcrumb" className="inbox-ticket-breadcrumb">Service Operations <span aria-hidden="true">/</span> <Link to="/tickets">My Tickets</Link></nav>
        <h2>{status && <status.Icon className="inbox-status-icon" data-tone={status.tone} aria-label={status.label} size={21}/>} {ticket?.subject ?? item.title}</h2>
        <div className="inbox-thread-log">
          {entries.length ? <ol>{entries.map(entry => <li key={entry.kind + entry.event.id}>
            <ThreadDescription entry={entry}/>
            <time dateTime={entry.event.created_at} title={dateLabel(entry.event.created_at)}>
              {dateFormat.format(new Date(entry.event.created_at))} at {timeFormat.format(new Date(entry.event.created_at)).toLowerCase()}
            </time>
          </li>)}</ol> : <Empty text="No ticket activity to show."/>}
        </div>
      </div>
    </section>
    {ticket ? <TicketInspector ticket={ticket}/> : <aside className="inbox-inspector"><Empty text="Ticket details are unavailable."/></aside>}
  </div>
}

export function Inbox({ query, profileId }: { query: ReturnType<typeof useNotifications>; profileId: string }) {
  const context = useQuery(loadTicketContext, [], true)
  const [preferences, setPreferences] = useState(() => readInboxPreferences(profileId))
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === null || event.key === 'exceed.inbox.triage.' + profileId) setPreferences(readInboxPreferences(profileId))
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [profileId])
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const dismissSettings = useDropdownDismiss<HTMLDivElement>(() => setSettingsOpen(false), settingsOpen)
  const [snoozeId, setSnoozeId] = useState<string>()
  const [selected, setSelected] = useState<Notification>()
  const [focused, setFocused] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const action = useAction()
  const unread = query.data?.filter(item => !item.read_at).length ?? 0
  const available = (query.data ?? []).filter(item => !isInboxArchived(preferences, item.id, context.data?.tickets.get(item.ticket_id)?.status) && !(preferences.snoozed[item.id] > now))
  const visible = available.filter(item => matchesFilter(item, filter, context.data?.tickets.get(item.ticket_id)))

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  function savePreferences(next: InboxPreferences) {
    writeInboxPreferences(profileId, next)
    setPreferences(next)
  }

  function markRead(id?: string) {
    void action.run(async () => {
      await rpc('read_notifications', id ? { p_id: id } : {})
      query.reload()
    })
  }

  function open(item: Notification) {
    if (action.pending) return
    setSelected(item)
    setFocused(item.id)
    setSettingsOpen(false)
    setSnoozeId(undefined)
    if (!item.read_at) markRead(item.id)
  }

  function archive(item: Notification) {
    if (action.pending) return
    void action.run(async () => {
      if (!item.read_at) await rpc('read_notifications', { p_id: item.id })
      savePreferences({ ...preferences, archived: [...preferences.archived, item.id], restored: preferences.restored.filter(id => id !== item.id) })
      if (!item.read_at) query.reload()
    }, 'Inbox item archived.')
  }

  function snooze(id: string, until: number) {
    if (until <= Date.now()) return
    void action.run(async () => {
      savePreferences({ ...preferences, snoozed: { ...preferences.snoozed, [id]: until } })
      setSnoozeId(undefined)
    }, 'Snoozed until ' + dateLabel(new Date(until).toISOString()) + '.')
  }

  function back() {
    setSelected(undefined)
    if (focused) requestAnimationFrame(() => document.getElementById(rowId(focused))?.focus())
  }

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Escape') {
        if (snoozeId) setSnoozeId(undefined)
        else if (settingsOpen) setSettingsOpen(false)
        else if (selected) back()
        return
      }
      if (selected || settingsOpen || snoozeId || action.pending || !visible.length) return
      const target = event.target
      if (target instanceof HTMLElement && (target.matches('input, select, textarea') || target.isContentEditable)) return
      const key = event.key.toLowerCase()
      const index = visible.findIndex(item => item.id === focused)
      if (['j', 'k', 'arrowdown', 'arrowup'].includes(key)) {
        event.preventDefault()
        const step = key === 'j' || key === 'arrowdown' ? 1 : -1
        const next = index === -1 ? (step === 1 ? 0 : visible.length - 1) : Math.max(0, Math.min(visible.length - 1, index + step))
        setFocused(visible[next].id)
        document.getElementById(rowId(visible[next].id))?.focus()
      } else if (key === 'enter' || key === 'e') {
        if (key === 'enter' && target instanceof HTMLElement && target.closest('button, a') && !target.closest('.inbox-message-open')) return
        const item = visible[index]
        if (!item) return
        event.preventDefault()
        if (key === 'e') archive(item)
        else open(item)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  })

  if (selected) {
    return <section className="panel inbox-panel" aria-label="Inbox item">
      {action.error && <div className="px-4 pt-3"><ActionFeedback action={action}/></div>}
      <QueryState query={context}>{data => <InboxDetail item={selected} context={data} back={back}/>}</QueryState>
    </section>
  }

  return <section className="panel inbox-panel" aria-label="Inbox">
    <header className="panel-heading inbox-heading">
      <div className="inbox-toolbar-start">
        <h1>Inbox</h1>
        <div className="inbox-triage-pills" role="group" aria-label="Inbox triage">
          {Object.entries(filters).map(([key, label]) => <button key={key} type="button" className="button secondary"
            aria-pressed={filter === key} onClick={() => { setFilter(key as InboxFilter); setFocused(undefined); setSnoozeId(undefined) }}>
            {label}{key === 'all' && <span className="inbox-triage-count">{available.length}</span>}
          </button>)}
        </div>
      </div>
      <div className="inbox-toolbar-end">
        <span className="sr-only" aria-live="polite">{unread} unread</span>
        <div {...dismissSettings} className="inbox-control">
          <button type="button" className="button secondary icon-button" aria-label="Inbox settings" aria-expanded={settingsOpen}
            aria-controls="inbox-settings" onClick={() => { setSnoozeId(undefined); setSettingsOpen(!settingsOpen) }}><Settings size={16}/></button>
          {settingsOpen && <div id="inbox-settings" className="panel inbox-popover inbox-settings">
            <label className="inbox-setting"><span>Auto-archive completed tickets</span>
              <input role="switch" type="checkbox" checked={preferences.autoArchive} disabled={action.pending}
                onChange={event => {
                  const autoArchive = event.target.checked
                  void action.run(async () => savePreferences({ ...preferences, autoArchive }))
                }}/>
            </label>
          </div>}
        </div>
        <button type="button" className="button secondary" disabled={!unread || action.pending} onClick={() => markRead()}><Check size={16}/> Clear all</button>
      </div>
    </header>
    {action.error && <div className="px-4 pt-3"><ActionFeedback action={action}/></div>}
    <QueryState query={query}>{() => <QueryState query={context}>{data => <MessageList items={visible} context={data}
      now={now} pending={action.pending} focused={focused} snoozeId={snoozeId} actions={{
        open, archive, snooze, closeSnooze: id => setSnoozeId(previous => previous === id ? undefined : previous), toggleSnooze: id => { setSettingsOpen(false); setSnoozeId(previous => previous === id ? undefined : id) },
      }}/>}</QueryState>}</QueryState>
  </section>
}
