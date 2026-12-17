import { useDetailsMenu } from '../../lib/dropdown-dismiss'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Blocks, Folder, List, Lock, Plus, UsersRound } from 'lucide-react'
import { TicketAssignees } from '../../components/TicketAssignees'
import { Avatar } from '../../components/Overview'
import { AvailabilityAvatar } from '../../components/AvailabilityAvatar'
import { Modal } from '../../components/Modal'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { resolutionDueLabel } from '../../lib/dates'
import { assignedTo, ticketAssignees, canEditTicket, roles, workflowStatus, type Profile, type Ticket } from '../../lib/service-desk'
import { rpc, type spaceQueues } from '../../services/workspace'
import { moveSpaceTicket, publicSpaceComments } from '../../services/spaces'
import { permissionFor } from '../../lib/spaces'
import { staffStatusLabel, TicketQueue } from '../tickets/Tickets'
import { SpaceChangeDialog, type SpaceChange } from './SpaceChangeDialog'
import { SpaceMark } from './SpaceDialog'
import './spaces.css'

const workload = [
  { label: 'All Tickets', status: null },
  { label: 'To Do', status: 'Open' },
  { label: 'For Revision', status: 'On Hold' },
  { label: 'For Review', status: 'In Progress' },
  { label: 'Complete', status: 'Resolved' },
] as const

export type AvailableSpaces = Awaited<ReturnType<typeof spaceQueues>>
export type SpacesQuery = ReturnType<typeof useQuery<AvailableSpaces>>
export type SpaceGroup = AvailableSpaces[number]['groups'][number]

export function spaceHref(group?: string, member?: string, scope?: { folder?: string; list?: string }) {
  const params = new URLSearchParams()
  if (group) params.set('group', group)
  if (member) params.set('member', member)
  if (scope?.folder) params.set('folder', scope.folder)
  if (scope?.list) params.set('list', scope.list)
  return params.size ? '/spaces?' + params.toString() : '/spaces'
}

function SpaceConversation({ ticket, canReply }: { ticket: Ticket; canReply: boolean }) {
  const query = useQuery(() => publicSpaceComments(ticket.id), [ticket.id])
  const action = useAction()
  return <div className="form-stack">
    <QueryState query={query}>{comments => comments.length > 0 && <ul className="space-replies">{comments.map(comment =>
      <li key={comment.id}><strong>{comment.actor_name}</strong><p>{comment.body}</p></li>)}</ul>}</QueryState>
    {canReply && <form className="form-stack" onSubmit={event => {
      event.preventDefault()
      if (action.pending) return
      const form = event.currentTarget
      const message = new FormData(form).get('message')
      void action.run(async () => {
        await rpc('add_ticket_comment', { p_ticket: ticket.id, p_body: message, p_space_view: true })
        form.reset()
        query.reload()
      })
    }}>
      <Field label="Public reply"><textarea name="message" required rows={2} maxLength={10000}/></Field>
      <ActionFeedback action={action}/>
      <button className="button secondary self-start" disabled={action.pending}>Send reply</button>
    </form>}
  </div>
}

function SpaceTicketInspector({ ticket, group, close }: { ticket?: Ticket; group?: SpaceGroup; close: () => void }) {
  return <Modal title={ticket?.subject ?? 'Ticket unavailable'} close={close}>
    {ticket ? <div className="form-stack p-5">
      <div className="flex items-center gap-2"><span className="font-mono text-sm">{ticket.number}</span>
        <span className="badge inline-flex items-center gap-1"><Lock size={13}/> Space preview</span></div>
      <dl className="detail-list">
        <dt>Status</dt><dd><Badge value={ticket.status} label={staffStatusLabel(ticket.status)}/></dd>
        <dt>Priority</dt><dd><Badge value={ticket.priority}/></dd>
        <dt>Space</dt><dd>{ticket.space_name}</dd>
        <dt>Assignee</dt><dd><TicketAssignees ticket={ticket}/></dd>
        <dt>Due Date</dt><dd><time dateTime={ticket.resolution_due_at}>{resolutionDueLabel(ticket)}</time></dd>
      </dl>
      <div><h3 className="font-semibold">Description</h3><p className="whitespace-pre-wrap wrap-anywhere">{ticket.description}</p></div>
      <SpaceConversation ticket={ticket} canReply={!!group && permissionFor(group) !== 'view'}/>
    </div> : <Empty text="This ticket is unavailable in the selected queue."/>}
  </Modal>
}

function OrganizeTickets({ group, tickets, reload }: { group: SpaceGroup; tickets: Ticket[]; reload: () => void }) {
  const action = useAction()
  if (!tickets.length || (group.lists?.length ?? 0) < 2) return null
  return <details className="panel space-organize">
    <summary>Move ticket to a List</summary>
    <form onSubmit={event => {
      event.preventDefault()
      if (action.pending) return
      const form = new FormData(event.currentTarget)
      void action.run(async () => {
        await moveSpaceTicket(group.id, String(form.get('ticket')), String(form.get('list')))
        reload()
      }, 'Ticket moved.')
    }}>
      <Field label="Ticket"><select name="ticket" required><option value="">Select a ticket</option>
        {tickets.map(ticket => <option key={ticket.id} value={ticket.id}>{ticket.number} · {ticket.subject}</option>)}
      </select></Field>
      <Field label="Destination List"><select name="list" required><option value="">Select a List</option>
        {group.lists?.map(list => <option key={list.id} value={list.id}>{group.folders?.find(folder => folder.id === list.folderId)?.name ? group.folders.find(folder => folder.id === list.folderId)!.name + ' / ' : ''}{list.name}</option>)}
      </select></Field>
      <button className="button secondary" disabled={action.pending}>Move ticket</button>
      <ActionFeedback action={action}/>
    </form>
  </details>
}

function SpaceContents({ group, folderId, listId, editable, reload }: {
  group: SpaceGroup; folderId?: string; listId?: string; editable: boolean; reload: () => void
}) {
  const [change, setChange] = useState<SpaceChange>()
  const navigate = useNavigate()
  const lists = group.lists ?? []
  const folders = group.folders ?? []
  if (!lists.length && !folders.length) return null
  const listRow = (list: (typeof lists)[number]) => <li key={list.id}>
    <Link to={spaceHref(group.id, undefined, { list: list.id })} aria-current={listId === list.id ? 'page' : undefined}>
      <List size={15} aria-hidden="true"/>{list.name}
    </Link>
    {editable && <div className="directory-actions">
      <button type="button" className="button secondary" onClick={() => setChange({ kind: 'list', action: 'rename', space: group, id: list.id, name: list.name })}>Rename</button>
      <button type="button" className="button secondary" onClick={() => setChange({ kind: 'list', action: 'delete', space: group, id: list.id, name: list.name })}>Delete</button>
    </div>}
  </li>
  return <Panel title="Folders and Lists">
    <ul className="space-contents">
      {folders.map(folder => <li key={folder.id}>
        <Link to={spaceHref(group.id, undefined, { folder: folder.id })} aria-current={!listId && folderId === folder.id ? 'page' : undefined}>
          <Folder size={15} aria-hidden="true"/>{folder.name}
        </Link>
        {editable && <div className="directory-actions">
          <button type="button" className="button secondary" onClick={() => setChange({ kind: 'list', action: 'create', space: group, folderId: folder.id })}>New List</button>
          <button type="button" className="button secondary" onClick={() => setChange({ kind: 'folder', action: 'rename', space: group, id: folder.id, name: folder.name })}>Rename</button>
          <button type="button" className="button secondary" onClick={() => setChange({ kind: 'folder', action: 'delete', space: group, id: folder.id, name: folder.name })}>Delete</button>
        </div>}
        {lists.some(list => list.folderId === folder.id) && <ul>{lists.filter(list => list.folderId === folder.id).map(listRow)}</ul>}
      </li>)}
      {lists.filter(list => !list.folderId).map(listRow)}
    </ul>
    {change && <SpaceChangeDialog change={change} close={() => setChange(undefined)} saved={target => {
      setChange(undefined)
      reload()
      if (target) navigate(target)
    }}/>}
  </Panel>
}

function ArchivedSpaces({ groups, reload }: { groups: SpaceGroup[]; reload: () => void }) {
  const [change, setChange] = useState<SpaceChange>()
  const navigate = useNavigate()
  if (!groups.length) return null
  return <Panel title="Archived Spaces">
    <ul className="space-contents">{groups.map(group => <li key={group.id}>
      <span>{group.name}</span>
      <div className="directory-actions">
        <button type="button" className="button secondary" onClick={() => setChange({ kind: 'space', action: 'restore', space: group })}>Restore</button>
        <button type="button" className="button secondary" onClick={() => setChange({ kind: 'space', action: 'delete', space: group })}>Delete</button>
      </div>
    </li>)}</ul>
    {change && <SpaceChangeDialog change={change} close={() => setChange(undefined)} saved={target => {
      setChange(undefined)
      reload()
      if (target) navigate(target)
    }}/>}
  </Panel>
}

function SpaceWorkspace({ spaces, profile, editGroup, reload, createTicket }: {
  spaces: AvailableSpaces; profile: Profile; editGroup: (group: SpaceGroup) => void; reload: () => void; createTicket?: () => void
}) {
  const [params, setParams] = useSearchParams()
  const space = spaces[0]
  if (!space) return <Panel><Empty icon={Blocks} text="No Spaces are available."/></Panel>

  const group = space.groups.find(item => item.id === params.get('group') && !item.archived)
  if (params.has('group') && !group) return <Panel><Empty icon={Blocks} text="This Space is unavailable."/><Link className="text-link m-4" to="/spaces">Back to Spaces</Link></Panel>
  if (!space.groups.some(item => !item.archived)) return <Panel><Empty icon={Blocks} text="No Spaces are available to your account."/></Panel>
  const list = group?.lists?.find(item => item.id === params.get('list'))
  const folder = group?.folders?.find(item => item.id === params.get('folder'))
  if ((params.has('list') && !list) || (params.has('folder') && !folder)) return <Panel><Empty text="This Folder or List is unavailable."/><Link className="text-link m-4" to={spaceHref(group?.id)}>Back to Space</Link></Panel>

  const scope = { list: list?.id, folder: folder?.id }
  const members = group ? space.members.filter(person => group.memberIds.includes(person.id)) : space.members
  const member = members.find(item => item.id === params.get('member'))
  if (params.has('member') && !member) return <Panel><Empty text="This member queue is unavailable."/><Link className="text-link m-4" to={spaceHref(group?.id, undefined, scope)}>Back to Spaces</Link></Panel>
  const groupTickets = group ? space.tickets.filter(ticket => ticket.space_id === group.id) : space.tickets
  const scopedTickets = list ? groupTickets.filter(ticket => ticket.space_list_id === list.id)
    : folder ? groupTickets.filter(ticket => group?.lists?.some(item => item.folderId === folder.id && item.id === ticket.space_list_id)) : groupTickets
  const tickets = member ? scopedTickets.filter(ticket => assignedTo(ticket, member.id)) : scopedTickets
  const inspected = tickets.find(ticket => ticket.id === params.get('ticket') && !canEditTicket(ticket, profile))
  const settings = profile.role === 'staff' && group && ['comment', 'view'].includes(permissionFor(group)) ? null : space.settings
  function inspect(ticket?: Ticket) {
    const next = new URLSearchParams(params)
    if (ticket) next.set('ticket', ticket.id)
    else next.delete('ticket')
    setParams(next, { replace: true })
  }
  const assignedCounts = new Map<string, number>()
  for (const ticket of scopedTickets) for (const person of ticketAssignees(ticket)) {
    assignedCounts.set(person.id, (assignedCounts.get(person.id) ?? 0) + 1)
  }

  return <div className="spaces-workspace">
    <Panel>
      <div className="spaces-overview">
        <div><h2><SpaceMark icon={group?.icon} color={group?.color}/> {list?.name ?? folder?.name ?? group?.name ?? space.name}</h2>
          <p>{list || folder ? (group?.name ?? '') + ' · ' : ''}{members.length} {members.length === 1 ? 'member' : 'members'}</p>
          {group?.description && <p>{group.description}</p>}</div>
        {group && profile.role === 'admin' && <button type="button" className="button secondary" onClick={() => editGroup(group)}>Manage Space</button>}
      </div>
      {members.length ? <div className="spaces-members" role="group" aria-label="Member queue selector">
        <Link to={spaceHref(group?.id, undefined, scope)} className="spaces-member" aria-current={!member ? 'page' : undefined}>
          <span className="avatar"><UsersRound size={16} aria-hidden="true"/></span>
          <span><strong>All Members</strong><small>Combined queue</small></span>
          <span className="spaces-member-count" aria-label={scopedTickets.length + ' tickets'}>{scopedTickets.length}</span>
        </Link>
        {members.map(person => {
          const count = assignedCounts.get(person.id) ?? 0
          return <Link to={spaceHref(group?.id, person.id, scope)} key={person.id} className="spaces-member" aria-current={person.id === member?.id ? 'page' : undefined}>
            {person.role === 'staff' ? <AvailabilityAvatar id={person.id} name={person.full_name} photo={person.avatar_url}/>
              : <Avatar name={person.full_name} photo={person.avatar_url}/>}
            <span><strong>{person.full_name}</strong><small>{roles[person.role]}</small></span>
            <span className="spaces-member-count" aria-label={count + ' assigned tickets'}>{count}</span>
          </Link>
        })}
      </div> : <div className="spaces-members"><p className="spaces-empty-people">
        {group ? 'No active members. Add Staff in Manage Space to assign new tickets.' : 'No active Space members yet.'}
      </p></div>}
    </Panel>
    {group && <SpaceContents key={group.id} group={group} folderId={folder?.id} listId={list?.id} editable={profile.role === 'admin'} reload={reload}/>}
    {!group && profile.role === 'admin' && <ArchivedSpaces groups={space.groups.filter(item => item.archived)} reload={reload}/>}
    <section className="panel spaces-workload" aria-label={(member?.full_name ?? 'All Members') + ' workload'}>
      <h2>{member ? member.full_name + '’s queue' : list ? 'List workload' : folder ? 'Folder workload' : 'Space workload'}</h2>
      <dl>{workload.map(({ label, status }) => <div key={label}>
        <dt>{label}</dt><dd>{status === null ? tickets.length : tickets.filter(ticket => workflowStatus(ticket.status) === status).length}</dd>
      </div>)}</dl>
    </section>
    {group && (profile.role === 'admin' || permissionFor(group) === 'full-edit') && <OrganizeTickets key={group.id} group={group}
      tickets={profile.role === 'admin' ? groupTickets : groupTickets.filter(ticket => assignedTo(ticket, profile.id))} reload={reload}/>}
    <TicketQueue key={[group?.id ?? space.id, list?.id, folder?.id, member?.id].join(':')} profile={profile} tickets={tickets} settings={settings}
      createTicket={createTicket} teamQueue teamGroupId={group?.id} inspect={inspect}/>
    {params.has('ticket') && <SpaceTicketInspector ticket={inspected} group={space.groups.find(item => item.id === inspected?.space_id)} close={() => inspect()}/>}
  </div>
}

function SpaceCreateMenu({ createSpace, createTicket }: { createSpace: () => void; createTicket?: () => void }) {
  const dismiss = useDetailsMenu()
  return <details {...dismiss} className="space-create-menu">
    <summary className="button primary"><Plus size={17} aria-hidden="true"/> New Task</summary>
    <div>{[{ label: 'Space', run: createSpace }, { label: 'Group ticket', run: createTicket }].map(item =>
      <button type="button" key={item.label} disabled={!item.run} aria-disabled={!item.run}
        title={!item.run ? 'Create a Space first' : undefined} onClick={item.run && (event => {
        const menu = event.currentTarget.closest('details')
        if (menu) { menu.open = false; menu.querySelector('summary')?.focus() }
        item.run?.()
      })}>{item.label}</button>
    )}</div>
  </details>
}

export function Spaces({ profile, query, editGroup, createTicket, addGroup }: {
  profile: Profile; query: SpacesQuery; editGroup: (group: SpaceGroup) => void; createTicket?: () => void; addGroup?: () => void
}) {
  const hasActiveSpace = !query.error && query.data?.some(workspace => workspace.groups.some(group => !group.archived))
  return <>
    <Title title="Spaces" actions={addGroup && createTicket &&
      <SpaceCreateMenu createSpace={addGroup} createTicket={hasActiveSpace ? createTicket : undefined}/>}/>
    <QueryState query={query}>{spaces => <SpaceWorkspace spaces={spaces} profile={profile} editGroup={editGroup} reload={query.reload} createTicket={createTicket}/>}</QueryState>
  </>
}
