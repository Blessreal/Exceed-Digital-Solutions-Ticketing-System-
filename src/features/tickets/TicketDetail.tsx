import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Clock3, Download, Eye, MessageSquare, Upload } from 'lucide-react'
import { AssigneeName, TicketAssignees } from '../../components/TicketAssignees'
import { Avatar } from '../../components/Overview'
import { ticketAssignees, statusLabel, allowedTransitions, canEditTicket, overdue, priorityLabel, type Priority, responseOverdue, type Activity, type Department, type Profile, type Settings, type Status, type Ticket } from '../../lib/service-desk'
import { records, rpc, single, submitForReview, ticketRoutingOptions } from '../../services/workspace'
import { dateLabel, manilaDateTimeInput, manilaDay, resolutionDueLabel } from '../../lib/dates'
import { ActionFeedback, Badge, Empty, ErrorBox, Field, Panel, PriorityIcon, QueryState } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { Modal } from '../../components/Modal'
import { AttachmentPreview, PreviewContent } from './AttachmentPreview'
import { PriorityDropdown } from './PriorityDropdown'
import { TicketOwnershipFields } from './TicketOwnershipFields'
import { TransitionFields } from './TransitionFields'
import { TicketPriority } from './TicketPriority'
import { ticketFiles } from '../../services/attachments'
import { isReviewAttachment, reviewAttachmentAccept, reviewAttachmentHelp } from '../../lib/review-attachments'
import './ticket-detail.css'

type History = { id: string; previous_status: Status | null; new_status: Status; actor_name: string; remarks: string; created_at: string }
type Assignment = import('../../lib/service-desk').AssignmentLifetime & {
  id: string; assignee_id?: string; assignee_name: string; avatar_url?: string; actor_name: string; remarks: string; created_at: string
}
type Resolution = { id: string; actor_name: string; description: string; actions: string; remarks: string; created_at: string }
type Attachment = {
  id: string; filename: string; object_path: string; uploaded_by?: string; review_history_id?: string | null
}
type Comment = { id: string; actor_name: string; body: string; internal: boolean; created_at: string }

export function TicketDetail({ profile }: { profile: Profile }) {
  const { id = '' } = useParams()
  const { hash,search } = useLocation()
  const initialStatus = new URLSearchParams(search).get('action')==='resolve'?'Resolved':''
  const staff = profile.role === 'staff'
  const query = useQuery(async () => {
    const ticket = await single<Ticket>('tickets', 'id', id)
    const filter: [string, string] = ['ticket_id', id]
    const [history, assignments, resolutions, attachments, comments, activity, settings] = await Promise.all([
      records<History>('ticket_status_history', filter, 'created_at'),
      records<Assignment>('ticket_assignments', filter, 'created_at'),
      staff ? [] : records<Resolution>('ticket_resolutions', filter, 'created_at'),
      records<Attachment>('ticket_attachments', filter),
      staff ? [] : records<Comment>('ticket_comments', filter, 'created_at'),
      staff ? [] : records<Activity>('activity_logs', filter, 'created_at'),
      single<Settings>('system_settings', 'id', true),
    ])
    return { ticket, history, assignments, resolutions, attachments, comments, activity, settings }
  }, [id, profile.id, profile.role], true)
  useEffect(()=>{
    if (!query.data || !hash) return
    const frame=requestAnimationFrame(()=>document.getElementById(hash.slice(1))?.scrollIntoView({block:'start'}))
    return ()=>cancelAnimationFrame(frame)
  },[query.data,hash])
  const spaceId = query.data?.ticket.space_visible ? query.data.ticket.space_id : null
  const ticketQueueLabel = profile.role === 'staff' ? 'My Tickets' : 'Individual Ticket'
  const back = <Link to={spaceId ? '/spaces?group=' + encodeURIComponent(spaceId) : '/tickets'} className="text-link">
    <ArrowLeft size={16}/> {spaceId ? 'Back to Space' : 'Back to ' + ticketQueueLabel}
  </Link>

  return <>
    {!query.data && back}
    <QueryState query={query}>{({ ticket, history, assignments, resolutions, attachments, comments, activity, settings }) => {
      const transitions = settings && canEditTicket(ticket, profile) ? allowedTransitions(ticket, profile.role) : []
      const canReply = !ticket.archived_at && !ticket.space_archived && canEditTicket(ticket, profile)
        && (profile.role === 'admin' || ticket.space_permission !== 'view')
      const canSubmitReview = staff && transitions.includes('In Progress')
      const reviewRemarks = staff ? history.find(item => item.new_status === 'In Progress')?.remarks : undefined
      // Older browser review uploads only recorded the uploader. Initial uploads recorded neither field.
      const reviewRecords = staff ? attachments.filter(file =>
        file.review_history_id === undefined ? Boolean(file.uploaded_by) : Boolean(file.review_history_id)) : []
      const reviewPaths = new Set(reviewRecords.map(file => file.object_path))
      const reviewIds = new Set(reviewRecords.map(file => file.id))
      const files = uniqueAttachments(attachments)
      const isReviewFile = (file: Attachment) => reviewPaths.has(file.object_path) || reviewIds.has(file.id)
      const reviewAttachments = files.filter(isReviewFile)
      const initialAttachments = files.filter(file => !isReviewFile(file))
      const hasReviewSubmission = Boolean(reviewRemarks || reviewAttachments.length)
      const conversation = <>
        <TicketTimeline comments={comments} activity={activity}/>
        {canReply && <CommentForm ticket={ticket.id}
          allowInternal={profile.role === 'admin' || ticket.space_permission !== 'comment'} reload={query.reload}/>}
      </>
      return <div className={'ticket-detail-split' + (staff ? ' ticket-detail-staff' : '')}>
        <article className="ticket-detail-main panel">
          <header className="ticket-detail-heading">
            <div className="ticket-detail-context">
              {back}
              <p><strong>{ticket.number}</strong>{' \u00B7 '}<span>Submitted <time dateTime={ticket.created_at}>{dateLabel(ticket.created_at)}</time></span></p>
            </div>
            <h1>{ticket.subject}</h1>
            <TicketMetadata ticket={ticket} profile={profile}/>
          </header>

          <section className="ticket-detail-section">
            <h2>Description</h2>
            <p className="whitespace-pre-wrap wrap-anywhere">{ticket.description || 'No description added.'}</p>
          </section>
          <section className="ticket-detail-section">
            <h2>Attachments</h2>
            {initialAttachments.length ? <TicketAttachments attachments={initialAttachments}/> : <p className="muted">No attachments.</p>}
          </section>

          {!staff && <div className="ticket-detail-section">
            <TicketActions ticket={ticket} reload={query.reload}/>
            {transitions.length > 0 && <div id="update-status" className="ticket-anchor">
              <Panel title="Update status">
                <StatusForm key={ticket.status + ':' + initialStatus} ticket={ticket} statuses={transitions}
                  initialStatus={initialStatus} reload={query.reload}/>
              </Panel>
            </div>}
          </div>}

          <div className="ticket-detail-history">
            {!staff && <Panel title="Resolution details">{resolutions.length ? <ol className="activity-list">{resolutions.map(item => <li key={item.id}>
              <span className="row-icon"><CheckCircle2 size={16}/></span><div className="min-w-0">
                <strong>{item.actor_name}</strong><p className="whitespace-pre-wrap wrap-anywhere">{item.description}</p>
                <p className="whitespace-pre-wrap wrap-anywhere"><b>Actions taken</b><br/>{item.actions}</p>
                {item.remarks && <p className="whitespace-pre-wrap wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small>
              </div></li>)}</ol> : <Empty text="No resolution has been recorded."/>}</Panel>}
            <Panel title="Status history">{history.length ? <ol className="activity-list">{history.map(item => <li key={item.id}>
              <span className="row-icon"><Clock3 size={15}/></span><div className="min-w-0"><Badge value={item.new_status}/>
                <p>{item.actor_name}{item.previous_status && ' \u00B7 From ' + statusLabel(item.previous_status)}</p>
                {item.remarks && <p className="wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small>
              </div></li>)}</ol> : <Empty/>}</Panel>
            <Panel title="Assignment history">{assignments.length ? <ol className="activity-list">{assignments.map(item => <li key={item.id}>
              <span className="row-icon"><Clock3 size={15}/></span><div className="min-w-0">
                <AssigneeName person={{ id: item.assignee_id, name: item.assignee_name, avatar_url: item.avatar_url }}/><p>Assigned by {item.actor_name}</p>
                {item.remarks && <p className="wrap-anywhere">{item.remarks}</p>}<small>{dateLabel(item.created_at)}</small>
              </div></li>)}</ol> : <Empty text="This ticket has no assignment history."/>}</Panel>
          </div>
        </article>

        {staff ? <aside id="update-status" className="ticket-review-side ticket-anchor" aria-label="Ticket workflow">
          {canSubmitReview ? <Panel title="Submit for review">
            <ReviewForm key={ticket.id + ':' + ticket.status} ticketId={ticket.id} reload={query.reload}/>
          </Panel> : transitions.length ? <Panel title="Update status">
            <StatusForm key={ticket.id + ':' + ticket.status} ticket={ticket} statuses={transitions} initialStatus="" reload={query.reload}/>
          </Panel> : null}
          {(!transitions.length || hasReviewSubmission) && <Panel title="Ticket status"><div className="form-stack p-5">
            <Badge value={ticket.status}/>
            {ticket.status === 'In Progress' && <p className="muted">Waiting for review.</p>}
            {hasReviewSubmission && <section className="form-stack">
              <h3 className="font-semibold">Submitted remarks</h3>
              <p className="whitespace-pre-wrap wrap-anywhere">{reviewRemarks || 'No remarks submitted.'}</p>
              {reviewAttachments.length > 0 && <TicketAttachments attachments={reviewAttachments}/>}
            </section>}
          </div></Panel>}
        </aside> : <aside id="activity" className="ticket-detail-side panel ticket-anchor" aria-labelledby="ticket-activity-heading">
          <div className="panel-heading"><h2 id="ticket-activity-heading">Conversation &amp; activity</h2></div>
          {conversation}
        </aside>}
      </div>
    }}</QueryState>
  </>
}

function ReviewForm({ ticketId, reload }: { ticketId: string; reload: () => void }) {
  const action = useAction()
  const submitting = useRef(false)
  const [files, setFiles] = useState<{ id: string; file: File }[]>([])
  const [fileError, setFileError] = useState('')

  function addFiles(incoming: FileList) {
    if (action.pending) return
    const valid: typeof files = []
    const rejected: string[] = []
    for (const file of Array.from(incoming)) {
      if (isReviewAttachment(file)) valid.push({
        id: JSON.stringify([file.name, file.size, file.lastModified, file.type]), file,
      })
      else rejected.push(file.name)
    }
    setFiles(previous => [...new Map([...previous, ...valid].map(item => [item.id, item])).values()])
    setFileError(rejected.length ? 'Could not add ' + rejected.join(', ') + '. ' + reviewAttachmentHelp : '')
  }

  return <form className="p-5" onSubmit={event => {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    const remarks = String(new FormData(event.currentTarget).get('remarks') ?? '')
    void action.run(async () => {
      await submitForReview(ticketId, remarks, files.map(({ file }) => file))
      reload()
    }, 'Ticket submitted for review.').finally(() => { submitting.current = false })
  }}>
    <fieldset className="form-stack" disabled={action.pending}>
      <Field label="Remarks"><textarea name="remarks" rows={3} maxLength={2000}/></Field>
      <fieldset className="submission-section"><legend>Review attachments</legend>
        <label className="upload" onDragOver={event => event.preventDefault()} onDrop={event => {
          event.preventDefault()
          addFiles(event.dataTransfer.files)
        }}>
          <Upload size={20} aria-hidden="true"/><span><strong>Drop files or choose files</strong><small>{reviewAttachmentHelp}</small></span>
          <input type="file" multiple accept={reviewAttachmentAccept} onChange={event => {
            if (event.target.files) addFiles(event.target.files)
            event.target.value = ''
          }}/>
        </label>
        {files.map(({ id, file }) => <AttachmentPreview key={id} file={file} remove={() =>
          setFiles(previous => previous.filter(item => item.id !== id))}/>)}
        <ErrorBox message={fileError}/>
      </fieldset>
      <ActionFeedback action={action}/>
      <button type="submit" className="button primary self-start">{action.pending ? 'Submitting…' : 'Submit for review'}</button>
    </fieldset>
  </form>
}

function TicketMetadata({ ticket, profile }: { ticket: Ticket; profile: Profile }) {
  const canEditPriority = profile.role === 'admin' && !ticket.archived_at && !ticket.space_archived
  return <div className="ticket-detail-metadata">
    <dl className="ticket-detail-properties">
      <dt>Status</dt><dd><Badge value={ticket.status}/></dd>
      <dt>Resolution due</dt><dd><time dateTime={ticket.resolution_due_at}>{resolutionDueLabel(ticket)}</time> {overdue(ticket) && <Badge value="Overdue"/>}</dd>
      <dt>Category</dt><dd>{ticket.category_name}</dd>
      <dt>Response due</dt><dd><time dateTime={ticket.response_due_at}>{dateLabel(ticket.response_due_at)}</time> {responseOverdue(ticket) && <Badge value="Overdue"/>}</dd>
      <dt>Last updated</dt><dd><time dateTime={ticket.updated_at}>{dateLabel(ticket.updated_at)}</time></dd>
    </dl>
    <dl className="ticket-detail-properties">
      <dt>Assignees</dt><dd><TicketAssignees ticket={ticket}/></dd>
      <dt>Priority</dt><dd className="ticket-detail-priority">
        {canEditPriority ? <TicketPriority ticket={ticket}/> : <span><PriorityIcon value={ticket.priority}/>{priorityLabel(ticket.priority)}</span>}
      </dd>
      <dt>Tags</dt><dd>{ticket.tags?.length ? <ul className="ticket-detail-tags">{ticket.tags.map(tag =>
        <li key={tag}>{tag}</li>)}</ul> : <span className="muted">None</span>}</dd>
      <dt>Requester</dt><dd className="ticket-detail-requester">
        <Avatar name={ticket.requester_name} mini/><span>{ticket.requester_name}<small>{ticket.requester_email}</small></span>
      </dd>
      {ticket.kind === 'group' && <><dt>Space</dt><dd>{ticket.space_name}</dd></>}
      {ticket.estimate_minutes != null && <><dt>Time estimate</dt><dd>{ticket.estimate_minutes} min</dd></>}
    </dl>
  </div>
}

const timelineDay = new Intl.DateTimeFormat('en-PH', { dateStyle: 'long', timeZone: 'Asia/Manila' })
const timelineTime = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' })

function TicketTimeline({ comments, activity }: { comments: Comment[]; activity: Activity[] }) {
  const viewport = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  useEffect(() => {
    if (followLatest.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
  }, [comments, activity])

  const entries = [
    ...comments.map(item => ({ kind: 'comment' as const, item })),
    ...activity.map(item => ({ kind: 'activity' as const, item })),
  ].sort((a, b) => Date.parse(a.item.created_at) - Date.parse(b.item.created_at))
  const days = new Map<string, typeof entries>()
  for (const entry of entries) {
    const day = manilaDay(entry.item.created_at)
    const group = days.get(day) ?? []
    group.push(entry)
    days.set(day, group)
  }
  return <div ref={viewport} className="ticket-detail-timeline" role="region" aria-label="Ticket timeline" tabIndex={0}
    onScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
      followLatest.current = scrollHeight - scrollTop - clientHeight < 32
    }}>
    {days.size ? [...days].map(([day, group]) => <section className="ticket-timeline-day" key={day}>
      <h3><time dateTime={day}>{timelineDay.format(new Date(group[0].item.created_at))}</time></h3>
      <ol>{group.map(entry => {
        const { item } = entry
        const timestamp = <time dateTime={item.created_at}>{timelineTime.format(new Date(item.created_at))}</time>
        return entry.kind === 'comment'
          ? <li key={'comment-' + item.id} className={'ticket-timeline-message ' + (entry.item.internal ? 'private-message' : '')}>
            <div className="ticket-timeline-entry-heading"><MessageSquare size={15} aria-hidden="true"/>
              <strong>{item.actor_name}</strong>{entry.item.internal && <Badge value="Internal note"/>}{timestamp}
            </div>
            <p>{entry.item.body}</p>
          </li>
          : <li key={'activity-' + item.id} className="ticket-timeline-event">
            <div className="ticket-timeline-entry-heading"><Clock3 size={14} aria-hidden="true"/>
              <span><strong>{entry.item.action}</strong>{' \u00B7 '}{item.actor_name}</span>{timestamp}
            </div>
            {entry.item.details && <p>{entry.item.details}</p>}
          </li>
      })}</ol>
    </section>) : <Empty text="No conversation or activity yet."/>}
  </div>
}

function uniqueAttachments(attachments: Attachment[]) {
  const ids = new Set<string>()
  const paths = new Set<string>()
  return attachments.filter(file => {
    if (ids.has(file.id) || paths.has(file.object_path)) return false
    ids.add(file.id)
    paths.add(file.object_path)
    return true
  })
}

function TicketAttachments({ attachments }: { attachments: Attachment[] }) {
  const [selected, setSelected] = useState<string>()
  const download = useAction()
  const preview = attachments.find(file => file.id === selected)

  function downloadFile(file: Attachment) {
    void download.run(async () => {
      const data = await ticketFiles.download(file.object_path)
      const url = URL.createObjectURL(data)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = file.filename
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    })
  }

  return <div className="form-stack">
    <ul className="form-stack">{attachments.map(file => <li className="flex flex-wrap items-center justify-between gap-2" key={file.id}>
      <span className="min-w-0 wrap-anywhere">{file.filename}</span>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button secondary" aria-label={'Preview ' + file.filename} onClick={() => setSelected(file.id)}>
          <Eye size={16} aria-hidden="true"/> Preview
        </button>
        <button type="button" className="button secondary" aria-label={'Download ' + file.filename} disabled={download.pending} onClick={() => downloadFile(file)}>
          <Download size={16} aria-hidden="true"/> Download
        </button>
      </div>
    </li>)}</ul>
    {!preview && <ActionFeedback action={download}/>}
    {preview && <Modal title="Attachment preview" close={() => setSelected(undefined)}>
      <div className="form-stack p-5">
        <p className="wrap-anywhere font-semibold">{preview.filename}</p>
        <StoredAttachmentPreview key={preview.object_path} file={preview}/>
        <ActionFeedback action={download}/>
        <button type="button" className="button secondary self-start" disabled={download.pending} onClick={() => downloadFile(preview)}>
          <Download size={16} aria-hidden="true"/> Download attachment
        </button>
      </div>
    </Modal>}
  </div>
}

function StoredAttachmentPreview({ file }: { file: Attachment }) {
  const preview = useQuery(() => ticketFiles.download(file.object_path), [file.object_path], true)
  return <QueryState query={preview}>{blob => <PreviewContent file={blob} filename={file.filename} embeddedPdf/>}</QueryState>
}

function TicketActions({ ticket,reload }: { ticket:Ticket; reload:()=>void }) {
  const [mode,setMode] = useState<'edit'|'delete'>()
  const action=useAction()
  const navigate=useNavigate()
  function archiveTicket() {
    void action.run(async () => {
      await rpc(ticket.archived_at ? 'restore_ticket' : 'archive_ticket', { p_ticket: ticket.id })
      if (ticket.archived_at) reload()
      else navigate('/archived')
    }, ticket.archived_at ? 'Ticket restored.' : 'Ticket archived.')
  }
  return <>
    <div className="flex flex-wrap gap-2 mb-4">
      {!ticket.archived_at && <>
        <button className="button secondary" disabled={ticket.space_archived} onClick={()=>setMode('edit')}>Edit ticket</button>
        <button className="button secondary" onClick={()=>setMode('delete')}>Delete ticket</button>
      </>}
      <button className="button secondary" disabled={action.pending} onClick={archiveTicket}>{ticket.archived_at ? 'Restore ticket' : 'Archive ticket'}</button>
      {!mode && <ActionFeedback action={action}/>}
    </div>
    {mode==='edit'&&<EditTicket ticket={ticket} close={()=>setMode(undefined)} saved={()=>{setMode(undefined);reload()}}/>}
    {mode==='delete'&&<Modal title="Delete ticket" close={()=>{if(!action.pending)setMode(undefined)}}>
      <div className="form-stack p-5"><p>Delete {ticket.number} and its conversation, history, and attachments from this browser?</p>
        <ActionFeedback action={action}/>
        <div className="flex gap-2"><button className="button primary" disabled={action.pending} onClick={()=>action.run(async()=>{
          await rpc('delete_ticket',{p_ticket:ticket.id})
          navigate(ticket.space_id ? '/spaces?group=' + encodeURIComponent(ticket.space_id) : '/tickets',{replace:true})
        },'Ticket deleted.')}>Confirm deletion</button><button className="button secondary" disabled={action.pending} onClick={()=>setMode(undefined)}>Cancel</button></div>
      </div>
    </Modal>}
  </>
}

function EditTicket({ ticket,close,saved }: { ticket:Ticket; close:()=>void; saved:()=>void }) {
  const [priority, setPriority] = useState<Priority | ''>(ticket.priority ?? '')
  const [space, setSpace] = useState(ticket.space_id ?? '')
  const [assignees, setAssignees] = useState(() => ticketAssignees(ticket).map(person => person.id))
  const query = useQuery(async () => {
    const [categories, ownership] = await Promise.all([records<Department>('ticket_categories'), ticketRoutingOptions()])
    return { categories, ownership }
  })
  const action=useAction()
  return <Modal title="Edit ticket" close={()=>{if(!action.pending)close()}}><QueryState query={query}>{({ categories, ownership }) =>
    <form className="form-stack p-5" onSubmit={event=>{
      event.preventDefault()
      if (action.pending || !priority) return
      const form=new FormData(event.currentTarget)
      void action.run(async()=>{
        const due = form.get('resolution_due')
        await rpc('edit_ticket',{p_ticket:ticket.id,p_subject:form.get('subject'),p_description:form.get('description'),p_category:form.get('category'),p_priority:priority,p_space:space,p_assignees:assignees,
          p_resolution_due: due === manilaDateTimeInput(ticket.resolution_due_at) ? undefined : due})
        saved()
      },'Ticket updated.')
    }}>
      <Field label="Subject"><input name="subject" required maxLength={160} defaultValue={ticket.subject}/></Field>
      <Field label="Description"><textarea name="description" maxLength={10000} rows={4} defaultValue={ticket.description}/></Field>
      <Field label="Category"><select name="category" defaultValue={ticket.category_id}><option value="">Uncategorized</option>{categories.filter(item=>item.active||item.id===ticket.category_id).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      <PriorityDropdown value={priority} onChange={setPriority}/>
      <TicketOwnershipFields kind={ticket.kind ?? 'individual'} options={ownership} space={space} assignees={assignees} changeSpace={setSpace} changeAssignees={setAssignees}/>
      <Field label="Resolution due"><input type="datetime-local" name="resolution_due" required defaultValue={manilaDateTimeInput(ticket.resolution_due_at)}/></Field>
      <ActionFeedback action={action}/><div className="flex gap-2"><button className="button primary" disabled={action.pending}>Save changes</button><button className="button secondary" disabled={action.pending} type="button" onClick={close}>Cancel</button></div>
    </form>
  }</QueryState></Modal>
}

function CommentForm({ ticket, allowInternal, reload }: { ticket: string; allowInternal: boolean; reload: () => void }) {
  const action = useAction()
  const [internalSelected,setInternal] = useState(false)
  const internal = allowInternal && internalSelected
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      await rpc('add_ticket_comment', { p_ticket: ticket, p_body: form.get('body'), p_internal: internal })
      reload()
    })
  }
  return <form onSubmit={submit} className={'form-stack composer p-5 '+(internal?'private-message':'')}>
    {allowInternal && <div className="segmented self-start"><button type="button" aria-pressed={!internal} onClick={()=>setInternal(false)}>Public reply</button><button type="button" aria-pressed={internal} onClick={()=>setInternal(true)}>Internal note</button></div>}
    <Field label={internal?'Internal note · staff only':'Write a public reply'}><textarea name="body" required maxLength={10000} rows={3} placeholder={internal?'Add troubleshooting context for authorized staff…':'Share an update with the requester…'}/></Field>
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending}>{action.pending ? 'Posting…' : internal?'Add internal note':'Send reply'}</button>
  </form>
}

function StatusForm({ ticket, statuses: nextStatuses, initialStatus, reload }: { ticket: Ticket; statuses: Status[]; initialStatus: string; reload: () => void }) {
  const [next, setNext] = useState<Status | ''>(() =>
    nextStatuses.length === 1 ? nextStatuses[0] : nextStatuses.find(status => status === initialStatus) ?? '')
  const action = useAction()
  return <form className="form-stack p-5" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!next) return
    void action.run(async () => {
      await rpc('change_ticket_status', { p_ticket: ticket.id, p_status: next, p_remarks: form.get('remarks'), p_resolution: form.get('resolution'), p_actions: form.get('actions') })
      reload()
    })
  }}>
    <Field label="New status"><select value={next} onChange={event => setNext(nextStatuses.find(status=>status===event.target.value)??'')} required><option value="" disabled>Select status</option>{nextStatuses.map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></Field>
    {next && <TransitionFields from={ticket.status} status={next}/>}
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending || !next}>{action.pending ? 'Saving…' : 'Save status'}</button>
  </form>
}
