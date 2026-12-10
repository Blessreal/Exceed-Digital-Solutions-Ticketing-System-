import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDownUp, ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Columns3, Layers3, List, Plus, Search, Ticket as TicketIcon, Upload, X } from 'lucide-react'
import { allowedTransitions, client, dateLabel, errorText, openTicket, overdue, priorities, records, responseOverdue, rpc, single, statuses, type Department, type Profile, type Settings, type Status, type Ticket } from './data'
import { Avatar, StatCards } from './dashboard'
import { demoData } from './demo'
import { Modal } from './workspace'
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

export function Tickets({ profile, demo = false }: { profile: Profile; demo?: boolean }) {
  const [params,setParams] = useSearchParams()
  const [filters, setFilters] = useState(blankFilters)
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<typeof columns[number][0]>('created_at')
  const [descending, setDescending] = useState(true)
  const [view,setView] = useState<'table'|'kanban'>(()=>localStorage.getItem('exceed.ticket-view')==='kanban'?'kanban':'table')
  const [selected,setSelected] = useState<string[]>([])
  const [moving,setMoving] = useState<{ ticket:Ticket; status:Status }>()
  const action = useAction()
  const query = useQuery(async()=>{
    if (demo) return { tickets:demoData(profile).tickets,settings:null }
    const [tickets,settings] = await Promise.all([
      records<Ticket>('tickets',undefined,'created_at'),single<Settings>('system_settings','id',true),
    ])
    return { tickets,settings }
  },[profile.id,demo])
  const canSelect = profile.role==='admin' && !demo
  const priorityQueue = params.get('queue')==='priority'
  return <>
    <Title title={profile.role === 'employee' ? 'My tickets' : 'Ticket Management'} description="Track, prioritize, and manage support requests." actions={!demo && profile.role === 'employee' && <Link to="/tickets/new" className="button primary"><Plus size={18}/> New ticket</Link>}/>
    <QueryState query={query}>{({tickets,settings}) => {
      const filtered = filterTickets(priorityQueue?tickets.filter(ticket=>openTicket(ticket)&&(overdue(ticket)||responseOverdue(ticket)||['High','Critical'].includes(ticket.priority))):tickets, filters).sort((a, b) => {
        const result = sort === 'priority' ? priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
          : sort === 'status' ? statuses.indexOf(a.status) - statuses.indexOf(b.status)
            : (a[sort] ?? '').localeCompare(b[sort] ?? '', 'en', { numeric: true })
        return descending ? -result : result
      })
      const pages = Math.max(1, Math.ceil(filtered.length / 10))
      const current = Math.min(page, pages - 1)
      const visible = filtered.slice(current * 10, current * 10 + 10)
      return <>
        <StatCards items={[
          {label:'Accessible Tickets',value:tickets.length,note:'Within your access scope',icon:TicketIcon},
          {label:'Unassigned',value:tickets.filter(ticket=>openTicket(ticket)&&!ticket.assignee_id).length,note:'Waiting for support',icon:ClipboardList},
          {label:'In Progress',value:tickets.filter(ticket=>ticket.status==='In Progress').length,note:'Currently being handled',icon:Layers3,tone:'violet'},
          {label:'Overdue',value:tickets.filter(overdue).length,note:'Past resolution deadline',icon:CircleAlert,tone:'amber'},
        ]}/>
        <Panel title={priorityQueue?'Priority queue':'Ticket queue'} actions={<div className="flex flex-wrap gap-2">{priorityQueue&&<button className="button secondary" onClick={()=>{setParams({});setPage(0)}}>Show all tickets</button>}<div className="segmented">
          {(['table','kanban'] as const).map(mode=><button key={mode} aria-pressed={view===mode} onClick={()=>{setView(mode);localStorage.setItem('exceed.ticket-view',mode)}}>{mode==='table'?<List size={15}/>:<Columns3 size={15}/>} {mode==='table'?'Table':'Kanban'}</button>)}
        </div></div>}>
        <TicketFilters tickets={tickets} filters={filters} onChange={value => { setFilters(value); setPage(0) }}/>
        {canSelect&&selected.length>0&&<div className="selection-bar"><span>{selected.length} selected</span><button className="button secondary" onClick={()=>action.run(async()=>{
          await navigator.clipboard.writeText(tickets.filter(ticket=>selected.includes(ticket.id)).map(ticket=>ticket.number).join('\n'))
        },'Ticket references copied.')}>Copy references</button><button className="button secondary" onClick={()=>setSelected([])}>Clear selection</button></div>}
        {!moving && <div className="px-4"><ActionFeedback action={action}/></div>}
        {view==='kanban'? <Kanban tickets={filtered} onMove={setMoving} profile={profile} settings={settings}/> : <>
        {filtered.length ? <div className="table-scroll"><table>
          <thead><tr>{canSelect&&<th><input type="checkbox" aria-label="Select all tickets on this page" checked={visible.length>0&&visible.every(ticket=>selected.includes(ticket.id))} onChange={event=>setSelected(previous=>event.target.checked?[...new Set([...previous,...visible.map(ticket=>ticket.id)])]:previous.filter(id=>!visible.some(ticket=>ticket.id===id)))}/></th>}{columns.map(([key, label]) => <th key={key} aria-sort={sort === key ? descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => { setDescending(sort === key ? !descending : false); setSort(key); setPage(0) }}>{label}<ArrowDownUp size={12}/></button></th>)}<th>Actions</th></tr></thead>
          <tbody>{visible.map(ticket => <tr key={ticket.id}>{canSelect&&<td><input type="checkbox" aria-label={'Select '+ticket.number} checked={selected.includes(ticket.id)} onChange={event=>setSelected(previous=>event.target.checked?[...previous,ticket.id]:previous.filter(id=>id!==ticket.id))}/></td>}{columns.map(([key]) => <td key={key}>
            {key === 'status' || key === 'priority' ? <Badge value={ticket[key]}/> : key === 'created_at' || key === 'updated_at' ? dateLabel(ticket[key]) :
              key === 'number' ? <Link className="text-link font-semibold" to={'/tickets/' + ticket.id}>{ticket.number}</Link> : ticket[key] ?? 'Unassigned'}
          </td>)}<td><Link className="button secondary icon-button" aria-label={'Open '+ticket.number} to={'/tickets/' + ticket.id}><ArrowUpRight size={15}/></Link></td></tr>)}</tbody>
        </table></div> : <Empty text="No tickets match these filters."/>}
        <div className="pagination"><span>{filtered.length} tickets · Page {current + 1} of {pages}</span><div>
          <button className="button secondary icon-button" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={17}/></button>
          <button className="button secondary icon-button" aria-label="Next page" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight size={17}/></button>
        </div></div>
        </>}
      </Panel></>
    }}</QueryState>
    {moving&&<Modal title={'Move to '+moving.status} close={()=>setMoving(undefined)}><form className="form-stack p-5" onSubmit={event=>{
      event.preventDefault()
      const values=new FormData(event.currentTarget)
      void action.run(async()=>{
        await rpc('change_ticket_status',{p_ticket:moving.ticket.id,p_status:moving.status,p_remarks:values.get('remarks'),p_resolution:values.get('resolution'),p_actions:values.get('actions')})
        setMoving(undefined);query.reload()
      },'Ticket status updated.')
    }}><p>{moving.ticket.number} · {moving.ticket.subject}</p>
      {moving.status==='Resolved'&&<><Field label="Resolution summary"><textarea name="resolution" required maxLength={10000}/></Field><Field label="Actions taken"><textarea name="actions" required maxLength={10000}/></Field></>}
      <Field label="Remarks"><textarea name="remarks" maxLength={2000}/></Field><ActionFeedback action={action}/>
      <div className="flex gap-2"><button className="button primary" disabled={action.pending}>Confirm move</button><button className="button secondary" type="button" onClick={()=>setMoving(undefined)}>Cancel</button></div>
    </form></Modal>}
  </>
}

function Kanban({ tickets, profile, settings, onMove }: { tickets: Ticket[]; profile: Profile; settings: Settings|null; onMove: (move:{ticket:Ticket;status:Status})=>void }) {
  const [dragging,setDragging] = useState<Ticket>()
  const [over,setOver] = useState<Status>()
  const transitions = (ticket:Ticket) => settings?allowedTransitions(ticket,profile.role,settings):[]
  return <div className="kanban-scroll"><div className="kanban-board">
    {statuses.map(status=>{
      const group=tickets.filter(ticket=>ticket.status===status)
      const canDrop=Boolean(dragging&&transitions(dragging).includes(status))
      return <section key={status} className={'kanban-column '+(canDrop&&over===status?'drop-active':'')} onDragOver={event=>{
        if (canDrop) {event.preventDefault();event.dataTransfer.dropEffect='move';setOver(status)}
      }} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setOver(undefined)}} onDrop={event=>{
        if (!dragging||!canDrop) return
        event.preventDefault();onMove({ticket:dragging,status});setDragging(undefined);setOver(undefined)
      }}>
        <header><Badge value={status}/><span>{group.length}</span></header>
        {group.length?group.map(ticket=>{
          const days=Math.max(0,Math.floor((Date.now()-Date.parse(ticket.created_at))/86400000))
          return <article key={ticket.id} className="kanban-card" draggable={transitions(ticket).length>0} onDragStart={event=>{
            event.dataTransfer.setData('text/plain',ticket.id);event.dataTransfer.effectAllowed='move';setDragging(ticket)
          }} onDragEnd={()=>{setDragging(undefined);setOver(undefined)}}>
            <Link to={'/tickets/'+ticket.id}><small>{ticket.number}</small><strong>{ticket.subject}</strong></Link>
            <div className="flex flex-wrap gap-1"><Badge value={ticket.priority}/>{overdue(ticket)?<Badge value="Overdue"/>:openTicket(ticket)&&Date.parse(ticket.resolution_due_at)-Date.now()<86400000?<Badge value="Due soon"/>:null}</div>
            <footer><span title={'Requester · '+ticket.requester_name}><Avatar name={ticket.requester_name}/></span>{ticket.assignee_name&&<span title={'Assigned to '+ticket.assignee_name}><Avatar name={ticket.assignee_name}/></span>}<small>{days===0?'Today':days+'d old'}</small></footer>
            {transitions(ticket).length>0&&<select aria-label={'Move '+ticket.number+' to status'} value="" onChange={event=>onMove({ticket,status:event.target.value as Status})}><option value="">Move to…</option>{transitions(ticket).map(next=><option key={next}>{next}</option>)}</select>}
          </article>
        }):<p className="empty-column">No tickets</p>}
      </section>
    })}
  </div></div>
}

export function NewTicket({ profile }: { profile: Profile }) {
  const action = useAction()
  const navigate = useNavigate()
  const [file, setFile] = useState<File>()
  const [category,setCategory] = useState('')
  const [priority,setPriority] = useState('Medium')
  const [dragOver,setDragOver] = useState(false)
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
    <QueryState query={query}>{({ department, categories }) => <div className="submission-grid"><Panel title="Request information">
      <form className="form-stack p-5 sm:p-6" onSubmit={submit}>
        <Field label="Subject *"><input name="subject" placeholder="Briefly describe the issue" maxLength={160} required/></Field>
        <div className="form-grid">
          <Field label="Category *"><select name="category" required value={category} onChange={event=>setCategory(event.target.value)}><option value="" disabled>Select a category</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
          <Field label="Priority *"><select name="priority" value={priority} onChange={event=>setPriority(event.target.value)}>{priorities.map(priority => <option key={priority}>{priority}</option>)}</select></Field>
        </div>
        <fieldset className="submission-section"><legend>Description</legend><Field label="Describe the issue *"><textarea name="description" rows={6} maxLength={10000} required placeholder="Include what happened, when it started, and any steps you’ve tried."/></Field></fieldset>
        <fieldset className="submission-section"><legend>Supporting files</legend>
          <label className={'upload '+(dragOver?'drag-over':'')} onDragOver={event=>{event.preventDefault();setDragOver(true)}} onDragLeave={()=>setDragOver(false)} onDrop={event=>{event.preventDefault();setDragOver(false);setFile(event.dataTransfer.files[0])}}>
            <Upload size={22}/><span><strong>Drop a file or choose one</strong><small>PDF, PNG, JPEG, or text · Up to 10 MB</small></span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={event=>{setFile(event.target.files?.[0]);event.target.value=''}}/>
          </label>
          {file&&<div className="file-preview"><span><strong>{file.name}</strong><small>{(file.size/1024).toFixed(1)} KB</small></span><button className="button secondary icon-button" type="button" aria-label="Remove attachment" onClick={()=>setFile(undefined)}><X size={17}/></button></div>}
        </fieldset>
        <fieldset className="submission-section"><legend>Requester information</legend><div className="form-grid">
          <Field label="Requester name"><input value={profile.full_name} readOnly/></Field>
          <Field label="Email address"><input value={profile.email} readOnly/></Field>
          <Field label="Department"><input value={department?.name ?? 'No active department'} readOnly/></Field>
        </div></fieldset>
        {!department && <div className="feedback notice">An administrator must assign you to an active department before you can submit a ticket.</div>}
        <ActionFeedback action={action}/>
        <div className="flex flex-wrap gap-3"><button className="button primary" disabled={action.pending || !department || !categories.length}>{action.pending ? 'Submitting…' : 'Submit ticket'}</button><Link className="button secondary" to="/tickets">Cancel</Link></div>
      </form>
    </Panel><aside><Panel title="Before you submit"><div className="submission-guide">
      <h3>Category</h3><p>{categories.find(item=>item.id===category)?.name ?? 'Choose the closest match so support can triage your request.'}</p>
      <h3>Priority · {priority}</h3><p>{{Low:'A minor inconvenience with a workaround.',Medium:'The issue affects work, but you can still make progress.',High:'A core task is blocked or several people are affected.',Critical:'A critical service is unavailable with no workaround.'}[priority]}</p>
      <h3>Attachments</h3><p>A screenshot or error log can help. Remove passwords and other sensitive information before uploading.</p>
    </div></Panel></aside></div>}</QueryState>
  </>
}
