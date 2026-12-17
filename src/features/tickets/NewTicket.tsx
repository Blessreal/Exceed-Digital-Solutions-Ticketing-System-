import { useState, type FormEvent } from 'react'
import { Upload, X } from 'lucide-react'
import { records, rpc, ticketRoutingOptions } from '../../services/workspace'
import { ticketFiles } from '../../services/attachments'
import { errorText } from '../../lib/errors'
import { manilaDay, taskDeadline } from '../../lib/dates'
import { statusLabel, type Department, type Priority, type Profile, type Status, type Ticket, type TicketKind } from '../../lib/service-desk'
import { ActionFeedback, ErrorBox, Field, QueryState } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { Modal } from '../../components/Modal'
import { AttachmentPreview } from './AttachmentPreview'
import { TicketOwnershipFields } from './TicketOwnershipFields'
import { PriorityDropdown } from './PriorityDropdown'

const initialStatus: Status = 'Open'
const defaultTags = ['EXCEED Digital Solutions', 'CISCAL']
const attachmentTypes = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain']

export function NewTicket({ profile, close, kind, initialSpace, initialList }: { profile: Profile; close: () => void; kind: TicketKind; initialSpace?: string; initialList?: string }) {
  const action = useAction()
  const [files, setFiles] = useState<{ id: string; file: File }[]>([])
  const [fileError, setFileError] = useState('')
  const [priority, setPriority] = useState<Priority | ''>('Medium')
  const [space, setSpace] = useState(initialSpace ?? '')
  const [chosen, setAssignees] = useState<string[]>()
  const [tags, setTags] = useState<string[]>([])
  const [dragOver, setDragOver] = useState(false)
  const query = useQuery(async () => {
    const [categories, ownership, tickets] = await Promise.all([
      records<Department>('ticket_categories'), ticketRoutingOptions(), records<Ticket>('tickets'),
    ])
    const sort = (a: string, b: string) => a.localeCompare(b)
    const savedTags = tickets.flatMap(ticket => ticket.tags ?? []).sort(sort)
    const availableTags = new Map<string, string>()
    for (const name of [...defaultTags, ...savedTags]) {
      const key = name.toLocaleLowerCase()
      if (!availableTags.has(key)) availableTags.set(key, name)
    }
    return {
      categories: categories.filter(item => item.active).sort((a, b) => sort(a.name, b.name)),
      ownership,
      availableTags: [...availableTags.values()],
    }
  }, [profile.id])

  function addFiles(incoming: FileList) {
    if (action.pending) return
    const valid: typeof files = []
    const rejected: string[] = []
    for (const file of Array.from(incoming)) {
      if (file.size > 10 * 1024 * 1024 || !attachmentTypes.includes(file.type) || file.name.length > 255) rejected.push(file.name)
      else valid.push({ id: crypto.randomUUID(), file })
    }
    setFiles(previous => [...previous, ...valid])
    setFileError(rejected.length ? 'Could not add ' + rejected.join(', ') + '. Choose PDF, PNG, JPEG, or text files up to 10 MB with filenames up to 255 characters.' : '')
  }

  async function submit(event: FormEvent<HTMLFormElement>, assignees: string[]) {
    event.preventDefault()
    if (action.pending) return
    const form = new FormData(event.currentTarget)
    await action.run(async () => {
      const subject = String(form.get('subject')).trim()
      if (!subject) throw new Error('Enter a subject.')
      if (!priority) throw new Error('Select a priority.')
      if (!assignees.length) throw new Error('Select at least one assignee.')
      taskDeadline(form.get('due'), form.get('due_time'))
      const attachments: { path: string; name: string }[] = []
      try {
        for (const { file } of files) {
          const path = profile.id + '/' + crypto.randomUUID()
          await ticketFiles.upload(path, file)
          attachments.push({ path, name: file.name })
        }
        await rpc('submit_ticket', {
          p_subject: subject, p_description: form.get('description'), p_category: form.get('category'),
          p_status: form.get('status'), p_kind: kind, p_space: space, p_list: space === initialSpace ? initialList : undefined, p_assignees: assignees, p_due: form.get('due'), p_due_time: form.get('due_time'),
          p_priority: priority, p_tags: tags,
          p_attachments: attachments,
        })
      } catch (error) {
        const removed = await Promise.allSettled(attachments.map(file => ticketFiles.remove(file.path)))
        if (removed.some(result => result.status === 'rejected')) throw new Error(errorText(error) + ' Some unattached uploads could not be removed.')
        throw error
      }
      close()
    }, 'Task created.')
  }

  return <Modal title={kind === 'group' ? 'Create Group Ticket' : 'Create Individual Ticket'} close={close} pending={action.pending} className="create-ticket-dialog">
    <QueryState query={query}>{({ categories, ownership, availableTags }) => {
      const group = ownership.spaces.find(item => item.id === space)
      const assignees = chosen ?? (kind === 'group' ? ownership.people.filter(person => group?.memberIds.includes(person.id)).map(person => person.id) : [])
      return <form className="p-5 sm:p-6" onSubmit={event => submit(event, assignees)}>
        <fieldset className="form-stack" disabled={action.pending}>
          <Field label="Subject *"><input name="subject" maxLength={160} required autoFocus/></Field>
          <Field label="Add Description"><textarea name="description" rows={3} maxLength={10000}/></Field>
          <div className="form-grid">
            <Field label="Status *"><input type="text" value={statusLabel(initialStatus)} readOnly/></Field>
            <input type="hidden" name="status" value={initialStatus}/>
            <Field label="Due date *"><input type="date" name="due" min={manilaDay(new Date())} required onFocus={event => {
              event.currentTarget.min = manilaDay(new Date())
            }}/></Field>
            <Field label="Time (optional)"><input type="time" name="due_time"/></Field>
            <PriorityDropdown value={priority} onChange={setPriority}/>
            <Field label="Category"><select name="category" defaultValue=""><option value="">Uncategorized</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
          </div>
          <TicketOwnershipFields kind={kind} options={ownership} space={space} assignees={assignees} changeSpace={setSpace} changeAssignees={setAssignees}/>
          <div className="field">
            <label htmlFor="task-tag">Tags</label>
            {!!tags.length && <ul className="task-chips" aria-label="Selected tags">{tags.map(name => <li key={name}>
              {name}<button type="button" aria-label={'Remove tag ' + name} onClick={() => setTags(tags.filter(item => item !== name))}><X size={14} aria-hidden="true"/></button>
            </li>)}</ul>}
            <select id="task-tag" value="" onChange={event => {
              const name = event.target.value
              if (name) setTags(previous => previous.includes(name) ? previous : [...previous, name])
            }}>
              <option value="">Select a tag</option>
              {availableTags.map(name => <option key={name} value={name} disabled={tags.includes(name)}>{name}</option>)}
            </select>
          </div>
          <fieldset className="submission-section"><legend>Attachments</legend>
            <label className={'upload ' + (dragOver ? 'drag-over' : '')} onDragOver={event => { event.preventDefault(); if (!action.pending) setDragOver(true) }}
              onDragLeave={() => setDragOver(false)} onDrop={event => { event.preventDefault(); setDragOver(false); addFiles(event.dataTransfer.files) }}>
              <Upload size={22} aria-hidden="true"/><span><strong>Drop files or choose files</strong><small>PDF, PNG, JPEG, or text · Up to 10 MB per file</small></span>
              <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }}/>
            </label>
            <ErrorBox message={fileError}/>
            {files.map(({ id, file }) => <AttachmentPreview key={id} file={file} remove={() => setFiles(previous => previous.filter(item => item.id !== id))}/>)}
          </fieldset>
          {!ownership.canCreateTickets && <div className="feedback notice">Ticket creation is unavailable.</div>}
          <ActionFeedback action={action}/>
          <div className="flex flex-wrap gap-3">
            <button className="button primary" disabled={!ownership.canCreateTickets || !assignees.length}>{action.pending ? 'Creating…' : 'Create Task'}</button>
            <button type="button" className="button secondary" onClick={close}>Cancel</button>
          </div>
        </fieldset>
      </form>
    }}</QueryState>
  </Modal>
}
