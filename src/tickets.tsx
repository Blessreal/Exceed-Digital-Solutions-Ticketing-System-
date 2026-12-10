import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowDownUp, ArrowLeft, ChevronLeft, ChevronRight, Plus, Search, Upload } from 'lucide-react'
import { client, dateLabel, errorText, priorities, records, rpc, statuses, type Department, type Profile, type Ticket } from './data'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title, useAction, useQuery } from './ui'

export type Filters = { search: string; status: string; priority: string; category: string; department: string; assigned: string; from: string; to: string }
export const blankFilters: Filters = { search: '', status: '', priority: '', category: '', department: '', assigned: '', from: '', to: '' }

const manilaDay = (date: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(new Date(date))
export function filterTickets(tickets: Ticket[], filters: Filters) {
  const search = filters.search.trim().toLowerCase()
  return tickets.filter(ticket => (!search || [ticket.number, ticket.subject, ticket.requester_name, ticket.requester_email].some(value => value.toLowerCase().includes(search))) &&
    (!filters.status || ticket.status === filters.status) && (!filters.priority || ticket.priority === filters.priority) &&
    (!filters.category || ticket.category_name === filters.category) && (!filters.department || ticket.department_name === filters.department) &&
    (!filters.assigned || (ticket.assignee_id ?? 'unassigned') === filters.assigned) &&
    (!filters.from || manilaDay(ticket.created_at) >= filters.from) && (!filters.to || manilaDay(ticket.created_at) <= filters.to))
}

function FilterOptions({ values }: { values: string[] }) {
  return <>{[...new Set(values)].sort().map(value => <option key={value}>{value}</option>)}</>
}

export function TicketFilters({ filters, onChange, tickets }: { filters: Filters; onChange: (filters: Filters) => void; tickets: Ticket[] }) {
  const edit = (key: keyof Filters, value: string) => onChange({ ...filters, [key]: value })
  const assignees = new Map(tickets.filter(ticket => ticket.assignee_id).map(ticket => [ticket.assignee_id!, ticket.assignee_name!]))
  return <div className="filters">
    <Field label="Search"><div className="search-input"><Search size={16}/><input value={filters.search} placeholder="Ticket, subject, requester" onChange={event => edit('search', event.target.value)}/></div></Field>
    <Field label="Status"><select value={filters.status} onChange={event => edit('status', event.target.value)}><option value="">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}</select></Field>
    <Field label="Priority"><select value={filters.priority} onChange={event => edit('priority', event.target.value)}><option value="">All priorities</option>{priorities.map(priority => <option key={priority}>{priority}</option>)}</select></Field>
    <Field label="Category"><select value={filters.category} onChange={event => edit('category', event.target.value)}><option value="">All categories</option><FilterOptions values={tickets.map(ticket => ticket.category_name)}/></select></Field>
    <Field label="Department"><select value={filters.department} onChange={event => edit('department', event.target.value)}><option value="">All departments</option><FilterOptions values={tickets.map(ticket => ticket.department_name)}/></select></Field>
    <Field label="Assigned staff"><select value={filters.assigned} onChange={event => edit('assigned', event.target.value)}><option value="">All staff</option><option value="unassigned">Unassigned</option>{[...assignees].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
    <Field label="Submitted from"><input type="date" max={filters.to || undefined} value={filters.from} onChange={event => edit('from', event.target.value)}/></Field>
    <Field label="Submitted through"><input type="date" min={filters.from || undefined} value={filters.to} onChange={event => edit('to', event.target.value)}/></Field>
    {Object.values(filters).some(Boolean) && <button className="button secondary self-end" onClick={() => onChange(blankFilters)}>Clear filters</button>}
  </div>
}

const columns = [
  ['number','Ticket ID'], ['subject','Subject'], ['requester_name','Requester'], ['department_name','Department'], ['category_name','Category'],
  ['priority','Priority'], ['assignee_name','Assigned staff'], ['status','Status'], ['created_at','Date submitted'], ['updated_at','Last updated'],
] as const

export function Tickets({ profile }: { profile: Profile }) {
  const [filters, setFilters] = useState(blankFilters)
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<typeof columns[number][0]>('created_at')
  const [descending, setDescending] = useState(true)
  const query = useQuery(() => records<Ticket>('tickets', undefined, 'created_at'), [profile.id])
  return <>
    <Title title={profile.role === 'employee' ? 'My tickets' : 'Tickets'} description="Find requests and follow their progress." actions={profile.role === 'employee' && <Link to="/tickets/new" className="button primary"><Plus size={18}/> New ticket</Link>}/>
    <QueryState query={query}>{tickets => {
      const filtered = filterTickets(tickets, filters).sort((a, b) => {
        const result = sort === 'priority' ? priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
          : sort === 'status' ? statuses.indexOf(a.status) - statuses.indexOf(b.status)
            : (a[sort] ?? '').localeCompare(b[sort] ?? '', 'en', { numeric: true })
        return descending ? -result : result
      })
      const pages = Math.max(1, Math.ceil(filtered.length / 10))
      const current = Math.min(page, pages - 1)
      return <Panel>
        <TicketFilters tickets={tickets} filters={filters} onChange={value => { setFilters(value); setPage(0) }}/>
        {filtered.length ? <div className="table-scroll"><table>
          <thead><tr>{columns.map(([key, label]) => <th key={key} aria-sort={sort === key ? descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => { setDescending(sort === key ? !descending : false); setSort(key); setPage(0) }}>{label}<ArrowDownUp size={12}/></button></th>)}<th>Actions</th></tr></thead>
          <tbody>{filtered.slice(current * 10, current * 10 + 10).map(ticket => <tr key={ticket.id}>{columns.map(([key]) => <td key={key}>
            {key === 'status' || key === 'priority' ? <Badge value={ticket[key]}/> : key === 'created_at' || key === 'updated_at' ? dateLabel(ticket[key]) :
              key === 'number' ? <Link className="text-link font-semibold" to={'/tickets/' + ticket.id}>{ticket.number}</Link> : ticket[key] ?? 'Unassigned'}
          </td>)}<td><Link className="text-link" to={'/tickets/' + ticket.id}>View</Link></td></tr>)}</tbody>
        </table></div> : <Empty text="No tickets match these filters."/>}
        <div className="pagination"><span>{filtered.length} tickets · Page {current + 1} of {pages}</span><div>
          <button className="button secondary icon-button" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={17}/></button>
          <button className="button secondary icon-button" aria-label="Next page" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight size={17}/></button>
        </div></div>
      </Panel>
    }}</QueryState>
  </>
}

export function NewTicket({ profile }: { profile: Profile }) {
  const action = useAction()
  const navigate = useNavigate()
  const [file, setFile] = useState<File>()
  const query = useQuery(async () => {
    const [departments, categories] = await Promise.all([records<Department>('departments'), records<Department>('ticket_categories')])
    return { department: departments.find(item => item.id === profile.department_id && item.active), categories: categories.filter(item => item.active).sort((a,b) => a.name.localeCompare(b.name)) }
  }, [profile.department_id])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    await action.run(async () => {
      const subject = String(form.get('subject')).trim()
      const description = String(form.get('description')).trim()
      if (!subject || !description) throw new Error('Enter a subject and description.')
      const storage = client().storage.from('ticket-attachments')
      let path: string | null = null
      if (file) {
        if (file.size > 10 * 1024 * 1024 || !['application/pdf','image/png','image/jpeg','text/plain'].includes(file.type)) {
          throw new Error('Choose a PDF, PNG, JPEG, or text file up to 10 MB.')
        }
        path = profile.id + '/' + crypto.randomUUID()
        const { error } = await storage.upload(path, file)
        if (error) throw error
      }
      try {
        const id = await rpc<string>('submit_ticket', {
          p_subject: subject, p_description: description, p_category: form.get('category'),
          p_priority: form.get('priority'), p_path: path, p_filename: file?.name ?? null,
        })
        navigate('/tickets/' + id, { replace: true, state: { submitted: true } })
      } catch (error) {
        if (path) {
          const cleanup = await storage.remove([path])
          if (cleanup.error) throw new Error(errorText(error) + ' The unattached upload could not be removed.')
        }
        throw error
      }
    })
  }
  return <>
    <Link to="/tickets" className="text-link back-link"><ArrowLeft size={16}/> Back to tickets</Link>
    <Title title="Submit a ticket" description="Tell the support team what you need help with."/>
    <QueryState query={query}>{({ department, categories }) => <div className="max-w-4xl"><Panel title="Request details">
      <form className="form-stack p-5 sm:p-6" onSubmit={submit}>
        <Field label="Subject"><input name="subject" placeholder="Briefly describe the issue" maxLength={160} required/></Field>
        <div className="form-grid">
          <Field label="Requester name"><input value={profile.full_name} readOnly/></Field>
          <Field label="Email address"><input value={profile.email} readOnly/></Field>
          <Field label="Department"><input value={department?.name ?? 'No active department'} readOnly/></Field>
          <Field label="Category"><select name="category" required defaultValue=""><option value="" disabled>Select a category</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
          <Field label="Priority"><select name="priority" defaultValue="Medium">{priorities.map(priority => <option key={priority}>{priority}</option>)}</select></Field>
        </div>
        <Field label="Description"><textarea name="description" rows={6} maxLength={10000} required placeholder="Include what happened and any steps you’ve tried."/></Field>
        <label className="upload"><Upload size={22}/><span><strong>Attachment (optional)</strong><small>PDF, PNG, JPEG, or text · Up to 10 MB</small></span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={event => setFile(event.target.files?.[0])}/></label>
        {!department && <div className="feedback notice">An administrator must assign you to an active department before you can submit a ticket.</div>}
        <ActionFeedback action={action}/>
        <div className="flex flex-wrap gap-3"><button className="button primary" disabled={action.pending || !department || !categories.length}>{action.pending ? 'Submitting…' : 'Submit ticket'}</button><Link className="button secondary" to="/tickets">Cancel</Link></div>
      </form>
    </Panel></div>}</QueryState>
  </>
}
