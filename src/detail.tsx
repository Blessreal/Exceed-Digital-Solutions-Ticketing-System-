import { useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Clock3, Download, MessageSquare } from 'lucide-react'
import { ActivityRows } from './dashboard'
import { allowedTransitions, client, dateLabel, openTicket, overdue, records, responseOverdue, rpc, single, type Activity, type Profile, type Settings, type Staff, type Status, type Ticket } from './data'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title, useAction, useQuery } from './ui'

type History = { id: string; previous_status: Status | null; new_status: Status; actor_name: string; remarks: string; created_at: string }
type Assignment = { id: string; assignee_name: string; actor_name: string; remarks: string; created_at: string }
type Resolution = { id: string; actor_name: string; description: string; actions: string; remarks: string; created_at: string }
type Attachment = { id: string; filename: string; object_path: string }
type Comment = { id: string; actor_name: string; body: string; internal: boolean; created_at: string }

export function TicketDetail({ profile }: { profile: Profile }) {
  const { id = '' } = useParams()
  const { state } = useLocation()
  const query = useQuery(async () => {
    const ticket = await single<Ticket>('tickets', 'id', id)
    const filter: [string, string] = ['ticket_id', id]
    const [history, assignments, resolutions, attachments, comments, activity, settings, staff] = await Promise.all([
      records<History>('ticket_status_history', filter, 'created_at'),
      records<Assignment>('ticket_assignments', filter, 'created_at'),
      records<Resolution>('ticket_resolutions', filter, 'created_at'),
      records<Attachment>('ticket_attachments', filter),
      records<Comment>('ticket_comments', filter, 'created_at'),
      records<Activity>('activity_logs', filter, 'created_at'),
      single<Settings>('system_settings', 'id', true),
      profile.role === 'admin' && openTicket(ticket) ? rpc<Staff[]>('staff_workload') : Promise.resolve([]),
    ])
    return { ticket, history, assignments, resolutions, attachments, comments, activity, settings, staff }
  }, [id, profile.id, profile.role])
  const download = useAction()
  return <>
    <Link to="/tickets" className="text-link back-link"><ArrowLeft size={16}/> Back to tickets</Link>
    <QueryState query={query}>{({ ticket, history, assignments, resolutions, attachments, comments, activity, settings, staff }) => <>
      <Title title={ticket.subject} description={ticket.number + ' · Submitted ' + dateLabel(ticket.created_at)} actions={<div className="flex flex-wrap gap-2"><Badge value={ticket.status}/><Badge value={ticket.priority}/></div>}/>
      {state?.submitted && <div className="feedback success mb-5"><CheckCircle2 size={19}/> {ticket.number} was submitted. You’ll receive updates in Notifications.</div>}
      <div className="detail-grid">
        <div className="space-y-5 min-w-0">
          <Panel title="Description"><div className="p-5 whitespace-pre-wrap wrap-anywhere">{ticket.description}</div></Panel>
          <Panel title="Attachments">
            {attachments.length ? <div className="form-stack p-5">
              {attachments.map(file => <button key={file.id} className="button secondary justify-start break-all" disabled={download.pending} onClick={() => download.run(async () => {
                const { data, error } = await client().storage.from('ticket-attachments').download(file.object_path)
                if (error) throw error
                const url = URL.createObjectURL(data)
                const link = document.createElement('a')
                link.href = url
                link.download = file.filename
                link.click()
                window.setTimeout(() => URL.revokeObjectURL(url), 1000)
              })}><Download size={16}/>{file.filename}</button>)}<ActionFeedback action={download}/>
            </div> : <Empty text="No attachments."/>}
          </Panel>
          <Panel title="Conversation">
            {comments.length ? <ol className="activity-list">{comments.map(comment => <li key={comment.id}>
              <span className="row-icon"><MessageSquare size={15}/></span><div className="min-w-0">
                <strong>{comment.actor_name}</strong> {comment.internal && <Badge value="Internal note"/>}
                <p className="whitespace-pre-wrap wrap-anywhere">{comment.body}</p><small>{dateLabel(comment.created_at)}</small>
              </div></li>)}</ol> : <Empty text="No comments yet."/>}
            <CommentForm ticket={ticket.id} profile={profile} reload={query.reload}/>
          </Panel>
          <Panel title="Resolution details">{resolutions.length ? <ol className="activity-list">{resolutions.map(item => <li key={item.id}>
            <span className="row-icon"><CheckCircle2 size={16}/></span><div className="min-w-0">
              <strong>{item.actor_name}</strong><p className="whitespace-pre-wrap wrap-anywhere">{item.description}</p>
              <p className="whitespace-pre-wrap wrap-anywhere"><b>Actions taken</b><br/>{item.actions}</p>
              {item.remarks && <p className="whitespace-pre-wrap wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small>
            </div></li>)}</ol> : <Empty text="No resolution has been recorded."/>}</Panel>
          <Panel title="Activity timeline"><ActivityRows rows={activity}/></Panel>
        </div>
        <aside className="space-y-5 min-w-0">
          <Panel title="Ticket information"><dl className="detail-list">
            <dt>Requester</dt><dd>{ticket.requester_name}<small>{ticket.requester_email}</small></dd>
            <dt>Department</dt><dd>{ticket.department_name}</dd><dt>Category</dt><dd>{ticket.category_name}</dd>
            <dt>Assigned support</dt><dd>{ticket.assignee_name ?? 'Unassigned'}</dd>
            <dt>Response due</dt><dd>{dateLabel(ticket.response_due_at)} {responseOverdue(ticket) && <Badge value="Overdue"/>}</dd>
            <dt>Resolution due</dt><dd>{dateLabel(ticket.resolution_due_at)} {overdue(ticket) && <Badge value="Overdue"/>}</dd>
            <dt>Last updated</dt><dd>{dateLabel(ticket.updated_at)}</dd>
          </dl></Panel>
          {profile.role === 'admin' && openTicket(ticket) && <Panel title={ticket.assignee_id ? 'Reassign ticket' : 'Assign ticket'}><AssignmentForm ticket={ticket} staff={staff} smart={settings.smart_assignment} reload={query.reload}/></Panel>}
          {allowedTransitions(ticket, profile.role, settings).length > 0 && <Panel title="Update status"><StatusForm ticket={ticket} statuses={allowedTransitions(ticket, profile.role, settings)} reload={query.reload}/></Panel>}
          <Panel title="Status history">{history.length ? <ol className="activity-list">{history.map(item => <li key={item.id}><span className="row-icon"><Clock3 size={15}/></span><div className="min-w-0"><Badge value={item.new_status}/><p>{item.actor_name}{item.previous_status && ' · From ' + item.previous_status}</p>{item.remarks && <p className="wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small></div></li>)}</ol> : <Empty/>}</Panel>
          <Panel title="Assignment history">{assignments.length ? <ol className="activity-list">{assignments.map(item => <li key={item.id}><span className="row-icon"><Clock3 size={15}/></span><div className="min-w-0"><strong>{item.assignee_name}</strong><p>Assigned by {item.actor_name}</p>{item.remarks && <p className="wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small></div></li>)}</ol> : <Empty text="This ticket has no assignment history."/>}</Panel>
        </aside>
      </div>
    </>}</QueryState>
  </>
}

function CommentForm({ ticket, profile, reload }: { ticket: string; profile: Profile; reload: () => void }) {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      await rpc('add_ticket_comment', { p_ticket: ticket, p_body: form.get('body'), p_internal: form.has('internal') })
      reload()
    })
  }
  return <form onSubmit={submit} className="form-stack border-t border-slate-100 p-5">
    <Field label="Write a comment"><textarea name="body" required maxLength={10000} rows={3}/></Field>
    {profile.role !== 'employee' && <label className="check"><input type="checkbox" name="internal"/> Internal note (staff only)</label>}
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending}>{action.pending ? 'Posting…' : 'Post comment'}</button>
  </form>
}

function AssignmentForm({ ticket, staff, smart, reload }: { ticket: Ticket; staff: Staff[]; smart: boolean; reload: () => void }) {
  const action = useAction()
  const available = staff.filter(person => person.id !== ticket.assignee_id)
  const ordered = smart ? available : [...available].sort((a,b) => a.full_name.localeCompare(b.full_name))
  return <form className="form-stack p-5" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      await rpc('assign_ticket', { p_ticket: ticket.id, p_staff: form.get('staff'), p_remarks: form.get('remarks') })
      reload()
    })
  }}>
    {smart && ordered[0] && <p className="text-sm text-slate-600">Suggested based on active workload: <strong>{ordered[0].full_name}</strong></p>}
    <Field label="Support staff"><select name="staff" defaultValue="" required><option value="" disabled>{ordered.length ? 'Select staff' : 'No available staff'}</option>{ordered.map(person => <option key={person.id} value={person.id}>{person.full_name} · {person.active_count} active</option>)}</select></Field>
    <Field label="Assignment remarks"><textarea name="remarks" rows={2} maxLength={2000}/></Field>
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending || !ordered.length}>{action.pending ? 'Saving…' : ticket.assignee_id ? 'Reassign' : 'Assign ticket'}</button>
  </form>
}

function StatusForm({ ticket, statuses: nextStatuses, reload }: { ticket: Ticket; statuses: Status[]; reload: () => void }) {
  const [next, setNext] = useState('')
  const action = useAction()
  return <form className="form-stack p-5" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      await rpc('change_ticket_status', { p_ticket: ticket.id, p_status: next, p_remarks: form.get('remarks'), p_resolution: form.get('resolution'), p_actions: form.get('actions') })
      reload()
    })
  }}>
    <Field label="New status"><select value={next} onChange={event => setNext(event.target.value)} required><option value="" disabled>Select status</option>{nextStatuses.map(status => <option key={status} value={status}>{status === 'Open' ? 'Reopen ticket' : status}</option>)}</select></Field>
    {next === 'Resolved' && <>
      <Field label="Resolution description"><textarea name="resolution" rows={3} maxLength={10000} required/></Field>
      <Field label="Actions taken"><textarea name="actions" rows={3} maxLength={10000} required/></Field>
    </>}
    <Field label="Remarks"><textarea name="remarks" rows={2} maxLength={2000}/></Field>
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending || !next}>{action.pending ? 'Saving…' : 'Save status'}</button>
  </form>
}
