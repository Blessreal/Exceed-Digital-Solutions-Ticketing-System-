import { useDetailsMenu } from '../../lib/dropdown-dismiss'
import { ChevronDown, Search } from 'lucide-react'
import { assignedTo, isPriority, ticketAssignees, statusLabel, workflowStatus, workflowStatuses, type Profile, type Ticket } from '../../lib/service-desk'
import { AssigneeName } from '../../components/TicketAssignees'
import { Field } from '../../components/ui'
import { PriorityDropdown } from './PriorityDropdown'
import { manilaDay } from '../../lib/dates'

export type Filters = { search: string; status: string; priority: string; category: string; assigned: string; from: string; to: string }
export const blankFilters: Filters = { search: '', status: '', priority: '', category: '', assigned: '', from: '', to: '' }

export function filterTickets(tickets: Ticket[], filters: Filters, staff = false) {
  const search = filters.search.trim().toLowerCase()
  return tickets.filter(ticket => (!search || [ticket.number, ticket.subject, ticket.requester_name, ticket.requester_email, ...(staff ? [ticket.description, ticket.category_name] : [])].some(value => value.toLowerCase().includes(search))) &&
    (!filters.status || workflowStatus(ticket.status) === filters.status) && (!filters.priority || ticket.priority === filters.priority) &&
    (!filters.category || ticket.category_name === filters.category) &&
    (!filters.assigned || assignedTo(ticket, filters.assigned)) &&
    matchesDateRange(ticket.created_at, filters.from, filters.to))
}

function matchesDateRange(createdAt: string, from: string, to: string) {
  if (!from && !to) return true
  const day = manilaDay(createdAt)
  return (!from || day >= from) && (!to || day <= to)
}

function FilterOptions({ values }: { values: string[] }) {
  return <>{[...new Set(values)].sort().map(value => <option key={value}>{value}</option>)}</>
}

export function TicketSearch({ value, onChange, staff = false }: { value: string; onChange: (value: string) => void; staff?: boolean }) {
  return <Field label="Search"><div className="search-input"><Search size={16} aria-hidden="true"/><input type="search" value={value} placeholder={staff ? 'Ticket ID, title, or keyword' : 'Ticket, subject, requester'} onChange={event => onChange(event.target.value)}/></div></Field>
}

export function TicketFilters({ filters, onChange, tickets, compact = false, eligiblePeople, queue = false }: { filters: Filters; onChange: (filters: Filters) => void; tickets: Ticket[]; compact?: boolean; eligiblePeople?: Profile[]; queue?: boolean }) {
  const dismissAssignees = useDetailsMenu()
  const edit = (key: keyof Filters, value: string) => onChange({ ...filters, [key]: value })
  const people = eligiblePeople
    ? eligiblePeople.filter(person => person.active && person.role !== 'admin').map(person => ({ id: person.id, name: person.full_name, avatar_url: person.avatar_url }))
    : tickets.flatMap(ticketAssignees)
  const assignees = new Map(people.map(person => [person.id, person]))
  const selected = assignees.get(filters.assigned)
  return <div className={compact ? 'ticket-filter-bar ticket-filter-bar-compact' : 'ticket-filter-bar'}>
    <div className={'filters ticket-filters' + (compact && queue ? ' ticket-queue-search-only' : '')}>
    <TicketSearch value={filters.search} onChange={value => edit('search', value)}/>
    {!compact && <>
    <Field label="Status"><select value={filters.status} onChange={event => edit('status', event.target.value)}><option value="">All statuses</option>{workflowStatuses.map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></Field>
    <PriorityDropdown filter value={isPriority(filters.priority) ? filters.priority : ''} onChange={value => edit('priority', value)}/>
    <Field label="Category"><select value={filters.category} onChange={event => edit('category', event.target.value)}><option value="">All categories</option><FilterOptions values={tickets.map(ticket => ticket.category_name)}/></select></Field>
    {!queue && <>
    <fieldset className="field" aria-label="Assigned staff"><span>Assigned staff</span>
      <details {...dismissAssignees} className="task-priority">
        <summary aria-label={'Assigned staff: ' + (selected?.name ?? 'All staff')}>{selected ? <AssigneeName person={selected}/> : <span>All staff</span>}<ChevronDown size={16} className="task-priority-caret" aria-hidden="true"/></summary>
        <ul className="task-priority-options">
          {[{ id: '', name: 'All staff' }, ...[...assignees.values()].sort((a, b) => a.name.localeCompare(b.name))].map(person =>
            <li key={person.id}><button type="button" aria-pressed={filters.assigned === person.id} onClick={event => {
              const picker = event.currentTarget.closest('details')
              edit('assigned', person.id)
              if (picker) { picker.open = false; picker.querySelector('summary')?.focus() }
            }}>{assignees.has(person.id) ? <AssigneeName person={person}/> : person.name}</button></li>)}
        </ul>
      </details>
    </fieldset></>}
    </>}
    {!queue && <><Field label="Submitted from"><input type="date" lang={compact ? 'en-GB' : undefined} max={filters.to || undefined} value={filters.from} onChange={event => edit('from', event.target.value)}/></Field>
    <Field label="Submitted through"><input type="date" lang={compact ? 'en-GB' : undefined} min={filters.from || undefined} value={filters.to} onChange={event => edit('to', event.target.value)}/></Field></>}
    </div>
    {!compact && Object.values(filters).some(Boolean) && <div className="filter-actions"><button type="button" className="button secondary" onClick={() => onChange(blankFilters)}>Clear filters</button></div>}
  </div>
}
