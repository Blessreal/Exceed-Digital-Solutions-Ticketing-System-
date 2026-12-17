import { assignedTo, ticketAssignees, allowedTransitions, openTicket, priorities, priorityLabel, roles, statuses, type Role, type Status, type Ticket, type Profile, type Assignee, type Priority, type TicketKind, ticketKind, type DirectoryKind, type DirectoryArchiveEntry } from '../lib/service-desk'
import { manilaDateTimeInput, manilaDay, taskDeadline } from '../lib/dates'
import { normalizeEmail, requireAccount } from './auth'
import { canReadInternal, canSeeSpace, permissionFor } from '../lib/spaces'
import { activeTicketScope, canReadTicket as canRead, ticketSpace, spacesFor as teamGroupsFor } from './space-model'
import { type Account, type MockData, type NotificationRecord } from './data'
import { readWorkspace, ticketChangedEvent, writeWorkspace } from './store'
import { ticketFiles, type ReviewUpload } from './ticket-files'
import { purgeArchivedRecords } from './archive-cleanup'
import { isInboxArchived, readInboxPreferences, writeInboxPreferences } from '../features/notifications/inboxPreferences'

type Table = Exclude<keyof MockData,'sequence' | 'staffSamplesAdded' | 'ticketIntegrityMigrated' | 'teamGroups' | 'purgeAttachmentPaths' | 'dismissedDeadlineIds'>
type Args = Record<string,unknown>
const ticketTables = ['ticket_status_history','ticket_assignments','ticket_resolutions','ticket_comments','ticket_attachments'] as const

function administrator(actor:Account) {
  if(actor.role!=='admin') throw new Error('Administrator access is required.')
}
const visibleTeamGroups = (db: MockData, actor: Account) =>
  teamGroupsFor(db).filter(group => canSeeSpace(group, actor))

function withAssigneePhotos(assignees: Assignee[], profiles: Profile[]) {
  return assignees.map(person => ({ ...person, avatar_url: profiles.find(profile => profile.id === person.id)?.avatar_url }))
}

export async function spaceQueues() {
  const actor = requireAccount()
  const db = readWorkspace()
  const permittedGroups = visibleTeamGroups(db, actor)
  const permittedMembers = new Set(permittedGroups.flatMap(group => group.memberIds))
  const members = db.profiles
    .filter(account => account.active && permittedMembers.has(account.id))
    .map(({ id, full_name, role, avatar_url }) => ({ id, full_name, role, avatar_url }))
  const memberIds = new Set(members.map(member => member.id))
  const permittedIds = new Set(permittedGroups.filter(group => !group.archived).map(group => group.id))
  const tickets = db.tickets.filter(ticket => !ticket.archived_at && ticketKind(ticket) === 'group' && !!ticket.space_id && permittedIds.has(ticket.space_id)).map(ticket => ({
    ...ticket,
    requester_email: canRead(db, actor, ticket) ? ticket.requester_email : '',
    space_name: ticketSpace(db, ticket)?.name,
    space_permission: ticketSpace(db, ticket)?.permission,
    assignees: withAssigneePhotos(ticketAssignees(ticket), db.profiles),
  }))
  const groups = actor.role === 'admin' ? permittedGroups
    : permittedGroups.map(group => ({ ...group, memberIds: group.memberIds.filter(id => memberIds.has(id)) }))
  return [{ id: 'service-operations', name: 'Spaces', members, tickets, groups, settings: db.system_settings }]
}

function notificationsFor(db: MockData, actor: Account): NotificationRecord[] {
  const tickets = db.tickets.filter(ticket => canRead(db, actor, ticket))
  const visible = new Set(tickets.map(ticket => ticket.id))
  const saved = db.notifications.filter(item => item.recipient_id === actor.id && visible.has(item.ticket_id))
  const reminders: NotificationRecord[] = []
  const now = Date.now()
  const tomorrow = manilaDay(new Date(now + 86400000))
  for (const ticket of tickets) {
    if (actor.role !== 'staff' || !activeTicketScope(db, ticket) || !openTicket(ticket) || manilaDay(ticket.resolution_due_at) > tomorrow) continue
    const due = Date.parse(ticket.resolution_due_at)
    const late = due < now
    const id = ['deadline', actor.id, ticket.id, ticket.resolution_due_at, late ? 'late' : 'upcoming'].join(':')
    if (db.dismissedDeadlineIds?.includes(id)) continue
    reminders.push(saved.find(item => item.id === id) ?? {
      id, ticket_id: ticket.id, recipient_id: actor.id,
      title: late ? 'Resolution deadline overdue' : 'Resolution deadline approaching',
      message: ticket.number + ' · ' + ticket.subject,
      created_at: new Date(late ? due : Math.max(Date.parse(ticket.created_at), due - 86400000)).toISOString(),
      read_at: null,
    })
  }
  return [...saved.filter(item => !item.id.startsWith('deadline:')), ...reminders]
}
function publicProfile(account:Account):Profile {
  const { id,full_name,email,role,department_id,active,created_at,avatar_url }=account
  return { id,full_name,email,role,department_id,active,created_at,avatar_url }
}

function visibleRows(db:MockData,actor:Account,table:Table):object[] {
  const tickets=db.tickets.filter(ticket=>canRead(db,actor,ticket))
  const ids=new Set(tickets.map(ticket=>ticket.id))
  if(table==='profiles') return db.profiles.filter(person=>!person.archive && (actor.role==='admin'||person.id===actor.id)).map(publicProfile)
  if (table === 'tickets') return tickets.map(ticket => {
    const space = ticketSpace(db, ticket)
    return { ...ticket, kind: ticketKind(ticket), space_name: space?.name, space_permission: space && permissionFor(space), space_archived: space?.archived, space_visible: !!space && !space.archived && canSeeSpace(space, actor),
      assignees: withAssigneePhotos(ticketAssignees(ticket), db.profiles) }
  })
  if(table==='system_settings') return [db.system_settings]
  if(table==='notifications') return notificationsFor(db, actor)
  const internalIds = new Set(tickets.filter(ticket => canReadInternal(ticketSpace(db, ticket), actor)).map(ticket => ticket.id))
  if(table==='activity_logs') return db.activity_logs.filter(item=>actor.role==='admin'||(item.ticket_id&&ids.has(item.ticket_id)&&(!item.internal||internalIds.has(item.ticket_id))))
  if (table === 'ticket_comments') return db.ticket_comments.filter(row => ids.has(row.ticket_id) && (!row.internal || internalIds.has(row.ticket_id)))
  if(table==='departments'||table==='ticket_categories') return db[table].filter(item => !item.archive)
  if(table==='ticket_assignments') return db.ticket_assignments.filter(row => ids.has(row.ticket_id)).map(row => ({
    ...row, avatar_url: db.profiles.find(person => person.id === row.assignee_id)?.avatar_url,
  }))
  if(ticketTables.some(name=>name===table)) return db[table].filter(row=>ids.has(row.ticket_id))
  throw new Error('Unknown workspace record type.')
}

export async function records<T>(table:Table,filter?:[string,string],sort='id', includeArchived=false):Promise<T[]> {
  const db = readWorkspace()
  const rows=visibleRows(db,requireAccount(),table) as Record<string,unknown>[]
  return rows.filter(row => (table !== 'tickets' || includeArchived || activeTicketScope(db, row as unknown as Ticket)) && (!filter || row[filter[0]] === filter[1]))
    .sort((a,b)=>String(b[sort]??'').localeCompare(String(a[sort]??''))||String(a.id??'').localeCompare(String(b.id??''))) as T[]
}

export async function single<T>(table:Table,column:string,value:string|boolean):Promise<T> {
  const row=(await records<Record<string,unknown>>(table, undefined, 'id', true)).find(item=>item[column]===value)
  if(!row) throw new Error('This record is unavailable or outside your access.')
  return row as T
}

export async function ticketRoutingOptions() {
  const actor = requireAccount()
  administrator(actor)
  const db = readWorkspace()
  const people = db.profiles.filter(profile => profile.active && profile.role === 'staff').map(publicProfile)
  const counts = new Map(people.map(person => [person.id, db.tickets.filter(ticket => activeTicketScope(db, ticket) && openTicket(ticket) && assignedTo(ticket, person.id)).length]))
  people.sort((a, b) => (db.system_settings.smart_assignment ? counts.get(a.id)! - counts.get(b.id)! : 0) || a.full_name.localeCompare(b.full_name))
  return { spaces: teamGroupsFor(db).filter(space => !space.archived).sort((a, b) => a.name.localeCompare(b.name)),
    people, canCreateTickets: Boolean(ticketDepartment(db, actor)) }
}

function ticketDepartment(db: MockData, actor: Profile) {
  const active = db.departments.filter(item => item.active && !item.archive)
  return active.find(item => item.id === actor.department_id) ?? active.find(item => item.id === 'it') ?? active[0]
}

function validateOwnerChange(db: MockData, id: string) {
  if (db.tickets.some(ticket => assignedTo(ticket, id))) throw new Error('Reassign all tickets belonging to this staff member first.')

}

const str=(value:unknown)=>typeof value==='string'?value.trim():''
function required(value:unknown,label:string,max:number) {
  const text=str(value)
  if(!text||text.length>max) throw new Error(label+' must contain 1–'+max+' characters.')
  return text
}
function optionalText(value: unknown, label: string, max: number) {
  const text = str(value)
  return text ? required(text, label, max) : ''
}

function resolutionDeadline(value: unknown) {
  const instant = typeof value === 'string' ? Date.parse(value + '+08:00') : NaN
  if (!Number.isFinite(instant) || manilaDateTimeInput(new Date(instant)) !== value) {
    throw new Error('Enter a valid due date and time.')
  }
  return new Date(instant).toISOString()
}

function ticketFor(db:MockData,actor:Account,id:unknown) {
  const ticket=db.tickets.find(item=>item.id===id&&canRead(db,actor,item))
  if(!ticket) throw new Error('This ticket is unavailable or outside your access.')
  return ticket
}

export async function submitForReview(ticketId: string, remarks: string, files: readonly File[]) {
  const actor = requireAccount()
  await ticketFiles.withReviewUploads(ticketId, files, uploads =>
    runCommand('change_ticket_status', { p_ticket: ticketId, p_status: 'In Progress', p_remarks: remarks }, { actorId: actor.id, uploads }))
}

export function rpc<T = void>(name: string, args: Args = {}): Promise<T> {
  return runCommand<T>(name, args)
}

async function runCommand<T = void>(name: string, args: Args, review?: { actorId: string; uploads: ReviewUpload[] }): Promise<T> {
  const actor=requireAccount()
  const db=readWorkspace()
  const now=new Date().toISOString()
  const id=()=>crypto.randomUUID()
  const archiveRecord = (item: { active: boolean; archive?: DirectoryArchiveEntry['archive'] }) => {
    const reason = required(args.p_reason, 'Archive reason', 1000)
    item.archive = { reason, actor_id: actor.id, actor_name: actor.full_name, archived_at: now, was_active: item.active }
    item.active = false
    return reason
  }
  const audit=(action:string,ticket_id:string|null,details='',internal=false)=>db.activity_logs.push({ id:id(),ticket_id,action,details,internal,actor_name:actor.full_name,created_at:now })
  const notify=(recipient_id:string|null,ticket:Ticket,title:string)=>{
    if(recipient_id&&db.profiles.some(person=>person.id===recipient_id&&person.active)) db.notifications.push({ id:id(),recipient_id,ticket_id:ticket.id,title,message:ticket.number+' · '+ticket.subject,created_at:now,read_at:null })
  }
  const event=(ticket:Ticket)=>({id:id(),ticket_id:ticket.id,actor_name:actor.full_name,created_at:now})
  const deadlines=()=>({
    response_due_at:new Date(Date.parse(now)+db.system_settings.response_hours*3600000).toISOString(),
    resolution_due_at:new Date(Date.parse(now)+db.system_settings.resolution_hours*3600000).toISOString(),
  })
  const selectedPriority = () => {
    const priority = priorities.find(value => value === args.p_priority)
    if (!priority) throw new Error('Select a priority.')
    return priority
  }
  const ownership = (kind: TicketKind, current?: Ticket) => {
    const space = kind === 'group' ? teamGroupsFor(db).find(item => item.id === args.p_space && !item.archived) : undefined
    if (kind === 'group' && !space) throw new Error('Select an active Space.')
    const ids = Array.isArray(args.p_assignees) ? [...new Set(args.p_assignees)] : []
    const staff = db.profiles.filter(profile => profile.active && profile.role === 'staff')
    const members = staff.filter(profile => space?.memberIds.includes(profile.id))
    const retained = current && current.space_id === space?.id ? ticketAssignees(current).map(person => person.id) : []
    const eligible = space ? members : staff
    const unchanged = ids.length === retained.length && ids.every(id => retained.includes(String(id)))
    if (!ids.length) throw new Error('Select at least one assignee.')
    if (space && members.length > 1 && ids.length < 2 && !unchanged) throw new Error('Select at least two assignees for this group ticket.')
    const assignees = ids.map(staffId => {
      const person = eligible.find(profile => profile.id === staffId)
      if (!person) throw new Error('Select eligible active staff.')
      return { id: person.id, name: person.full_name }
    })
    return { kind, space_id: space?.id ?? null, assignees, assignee_id: assignees[0].id, assignee_name: assignees[0].name }
  }
  const updatePriority = (ticket: Ticket, priority: Priority) => {
    if (priority !== ticket.priority) {
      audit('Priority updated', ticket.id, priorityLabel(ticket.priority) + ' → ' + priorityLabel(priority))
      ticket.priority = priority
    }
  }
  const recordAssignment = (ticket: Ticket, person: Assignee, action: string) => {
    db.ticket_assignments.push({ ...event(ticket), assignee_id: person.id, assignee_name: person.name, remarks: '' })
    audit(action, ticket.id, person.name)
    notify(person.id, ticket, action)
  }
  const routing=(currentCategory?:string)=>{
    const category=db.ticket_categories.find(item=>item.id===args.p_category&&(item.active||item.id===currentCategory))
    if (!category && args.p_category !== '' && args.p_category != null) throw new Error('Select an active category.')
    const priority = selectedPriority()
    return {subject:required(args.p_subject,'Subject',160),description:optionalText(args.p_description,'Description',10000),category_id:category?.id ?? '',category_name:category?.name ?? 'Uncategorized',priority}
  }
  let result:unknown
  switch(name) {
    case 'purge_archive_and_activity': {
      administrator(actor)
      const preferences = new Map(db.profiles.map(profile => [profile.id, readInboxPreferences(profile.id)]))
      purgeArchivedRecords(db)
      const statuses = new Map(db.tickets.map(ticket => [ticket.id, ticket.status]))
      db.notifications = db.notifications.filter(item => {
        const settings = preferences.get(item.recipient_id)
        return !settings || !isInboxArchived(settings, item.id, statuses.get(item.ticket_id))
      })
      const dismissed = new Set(db.dismissedDeadlineIds)
      for (const [id, settings] of preferences) {
        for (const item of settings.archived) {
          if (item.startsWith('deadline:' + id + ':')) dismissed.add(item)
        }
      }
      db.dismissedDeadlineIds = [...dismissed]
      const paths = db.purgeAttachmentPaths ?? []
      writeWorkspace(db)
      try {
        const profiles = new Map(db.profiles.map(profile => [profile.id, profile]))
        for (const [id, settings] of preferences) {
          const profile = profiles.get(id)
          const retained = new Set(profile ? notificationsFor(db, profile).map(item => item.id) : [])
          writeInboxPreferences(id, {
            autoArchive: settings.autoArchive,
            archived: [],
            restored: settings.restored.filter(item => retained.has(item)),
            snoozed: Object.fromEntries(Object.entries(settings.snoozed).filter(([item, until]) => retained.has(item) && until > Date.now())),
          })
        }
        try {
          await ticketFiles.removeBatch(paths)
        } catch {
          throw new Error('Archived records and activity were cleared. Run cleanup again to retry removing archived attachment files.')
        }
        if (paths.length) {
          const current = readWorkspace()
          const removed = new Set(paths)
          current.purgeAttachmentPaths = current.purgeAttachmentPaths?.filter(path => !removed.has(path))
          writeWorkspace(current)
        }
      } finally {
        window.dispatchEvent(new Event(ticketChangedEvent))
      }
      return undefined as T
    }
    case 'staff_workload':
      administrator(actor)
      return db.profiles.filter(person=>person.role==='staff'&&person.active).map(person=>({id:person.id,full_name:person.full_name,avatar_url:person.avatar_url,active_count:db.tickets.filter(ticket=>assignedTo(ticket, person.id) && activeTicketScope(db, ticket) && openTicket(ticket)).length})).sort((a,b)=>a.active_count-b.active_count||a.full_name.localeCompare(b.full_name)) as T
    case 'submit_ticket': {
      administrator(actor)
      const department = ticketDepartment(db, actor)
      if (!department) throw new Error('Ticket creation is unavailable. No active routing record is configured.')
      const fields = routing()
      if (args.p_status !== 'Open') throw new Error('New tasks must start in TO DO.')
      if (args.p_kind !== 'group' && args.p_kind !== 'individual') throw new Error('Select a ticket scope.')
      const owner = ownership(args.p_kind)
      const listId = args.p_list
      if (listId != null && !teamGroupsFor(db).some(space => space.id === owner.space_id && space.lists?.some(list => list.id === listId))) throw new Error('Select a List in the chosen Space.')
      const due = taskDeadline(args.p_due, args.p_due_time, new Date(now))
      const tags = new Map<string, string>()
      if (Array.isArray(args.p_tags)) for (const value of args.p_tags) {
        const tag = required(value, 'Tag', 40)
        const key = tag.toLowerCase()
        if (!tags.has(key)) tags.set(key, tag)
      }
      const ticket: Ticket = {
        id:id(),number:'EXC-'+manilaDay(now).slice(0,4)+'-'+String(++db.sequence).padStart(5,'0'),...fields,
        requester_id:actor.id,requester_name:actor.full_name,requester_email:actor.email,department_id:department.id,department_name:department.name,
        status:'Open',...owner,space_list_id: typeof listId === 'string' ? listId : undefined,tags:[...tags.values()],
        created_at:now,updated_at:now,responded_at:null,resolved_at:null,...deadlines(),...due,
      }
      if (Array.isArray(args.p_attachments)) for (const attachment of args.p_attachments) {
        const path = str(attachment?.path)
        if (!path.startsWith(actor.id + '/')) throw new Error('Attachment path is invalid.')
        db.ticket_attachments.push({...event(ticket),object_path:path,filename:required(attachment?.name,'Filename',255)})
      }
      db.tickets.push(ticket)
      db.ticket_status_history.push({...event(ticket),new_status:'Open',previous_status:null,remarks:''})
      audit('Ticket submitted',ticket.id,ticket.subject)
      notify(actor.id,ticket,'Ticket submitted')
      for (const person of owner.assignees) recordAssignment(ticket, person, 'Ticket assigned')
      result=ticket.id
      break
    }
    case 'edit_ticket': {
      administrator(actor)
      const ticket=ticketFor(db,actor,args.p_ticket)
      if (!activeTicketScope(db, ticket)) throw new Error('Restore the ticket and its Space before editing it.')
      const owner = ownership(ticketKind(ticket), ticket)
      const previousIds = new Set(ticketAssignees(ticket).map(person => person.id))
      const { priority, ...fields } = routing(ticket.category_id)
      const resolutionDue = args.p_resolution_due
      if (resolutionDue !== undefined) Object.assign(ticket, { resolution_due_at: resolutionDeadline(resolutionDue), resolution_date_only: false })
      if (ticket.space_id !== owner.space_id) {
        delete ticket.space_list_id
        audit('Ticket moved to Space', ticket.id, teamGroupsFor(db).find(item => item.id === owner.space_id)!.name)
      }
      updatePriority(ticket, priority)
      Object.assign(ticket, fields, owner, { updated_at: now })
      audit('Ticket edited',ticket.id,ticket.subject)
      for (const person of owner.assignees) {
        if (previousIds.has(person.id)) notify(person.id, ticket, 'Ticket updated')
        else recordAssignment(ticket, person, 'Ticket reassigned')
      }
      const removed = [...previousIds].filter(id => !assignedTo(ticket, id))
      if (removed.length) audit('Assignees removed', ticket.id, db.profiles.filter(person => removed.includes(person.id)).map(person => person.full_name).join(', '))
      break
    }
    case 'update_ticket_priority': {
      administrator(actor)
      const ticket = ticketFor(db, actor, args.p_ticket)
      if (!activeTicketScope(db, ticket)) throw new Error('Restore the ticket and its Space before editing it.')
      const priority = selectedPriority()
      if (ticket.priority === priority) return undefined as T
      updatePriority(ticket, priority)
      ticket.updated_at = now
      for (const person of ticketAssignees(ticket)) notify(person.id, ticket, 'Ticket updated')
      break
    }
    case 'archive_ticket':
    case 'restore_ticket': {
      administrator(actor)
      const ticket = ticketFor(db, actor, args.p_ticket)
      if (name === 'archive_ticket') {
        ticket.archived_at = now
        ticket.archived_by = actor.id
      } else {
        delete ticket.archived_at
        delete ticket.archived_by
        delete ticket.archive_reason
      }
      audit(name === 'archive_ticket' ? 'Ticket archived' : 'Ticket restored', ticket.id, ticket.subject)
      break
    }
    case 'delete_ticket': {
      administrator(actor)
      const ticket=ticketFor(db,actor,args.p_ticket)
      const paths=db.ticket_attachments.filter(row=>row.ticket_id===ticket.id).map(row=>row.object_path)
      for(const path of paths) await ticketFiles.remove(path)
      db.tickets=db.tickets.filter(item=>item.id!==ticket.id)
      for(const table of ticketTables) {
        const rows=db[table]
        for(let index=rows.length-1;index>=0;index--) if(rows[index].ticket_id===ticket.id) rows.splice(index,1)
      }
      db.notifications=db.notifications.filter(item=>item.ticket_id!==ticket.id)
      db.activity_logs=db.activity_logs.map(item=>item.ticket_id===ticket.id?{...item,ticket_id:null}:item)
      audit('Ticket deleted',null,ticket.number+' · '+ticket.subject)
      break
    }
    case 'change_ticket_status': {
      const ticket=ticketFor(db,actor,args.p_ticket)
      if (ticket.archived_at) throw new Error('Restore this ticket before changing its status.')
      const space = ticketSpace(db, ticket)
      if (space?.archived) throw new Error('Restore the Space before changing ticket status.')
      if (actor.role === 'staff' && space && ['comment', 'view'].includes(permissionFor(space))) throw new Error('Your Space permission does not allow status changes.')
      if (Object.hasOwn(args, 'p_team_group')) {
        const groupId = args.p_team_group
        const groups = visibleTeamGroups(db, actor)
        const groupAllowed = groups.some(group => group.id === ticket.space_id && (groupId === null || group.id === groupId))
        if (!groupAllowed && !(actor.role === 'admin' && groupId === null)) throw new Error('This ticket is outside your space folder access.')
      }
      const status=statuses.find(value=>value===args.p_status) as Status|undefined
      if(!status||!allowedTransitions(ticket,actor.role).includes(status)) throw new Error('This status transition is not allowed.')
      if (review && (actor.id !== review.actorId || actor.role !== 'staff' || status !== 'In Progress')) {
        throw new Error('Your account changed before the review submission completed.')
      }
      const previous=ticket.status
      const remarks = status === 'On Hold' ? required(args.p_remarks, 'Revision note', 2000) : str(args.p_remarks).slice(0,2000)
      if(status==='Resolved') db.ticket_resolutions.push({...event(ticket),description:required(args.p_resolution,'Resolution summary',10000),actions:required(args.p_actions,'Actions taken',10000),remarks})
      const recipients = new Set([ticket.requester_id, ...ticketAssignees(ticket).map(person => person.id)])
      if (openTicket({ ...ticket, status })) ticket.resolved_at = null
      if (status === 'In Progress' || status === 'On Hold' || status === 'Resolved') ticket.responded_at ??= now
      if(status==='Resolved') ticket.resolved_at=now
      ticket.status=status
      ticket.updated_at=now
      const history = { ...event(ticket), previous_status: previous, new_status: status, remarks }
      db.ticket_status_history.push(history)
      for (const file of review?.uploads ?? []) {
        db.ticket_attachments.push({ ...event(ticket), object_path: file.path, filename: file.name,
          uploaded_by: actor.id, review_history_id: history.id })
      }
      const title=status==='Resolved'?'Ticket resolved':'Ticket status updated'
      audit(title,ticket.id,previous + ' → ' + status + (remarks ? ' · ' + remarks : ''))
      for(const recipient of recipients) if(recipient!==actor.id) notify(recipient,ticket,title)
      break
    }
    case 'add_ticket_comment': {
      const ticket = args.p_space_view === true ? db.tickets.find(item => item.id === args.p_ticket) : ticketFor(db, actor, args.p_ticket)
      const space = ticket && ticketSpace(db, ticket)
      if (!ticket || (args.p_space_view === true && (!space || space.archived || !canSeeSpace(space, actor)))) throw new Error('This ticket is unavailable or outside your access.')
      if (space?.archived) throw new Error('Restore the Space before replying.')
      if (actor.role === 'staff' && space && permissionFor(space) === 'view') throw new Error('Your Space permission is View Only.')
      if (ticket.archived_at) throw new Error('Restore this ticket before replying.')
      const internal=args.p_space_view !== true && args.p_internal===true
      if (actor.role === 'staff' && internal && space && permissionFor(space) === 'comment') throw new Error('Your Space permission allows public replies only.')
      db.ticket_comments.push({...event(ticket),body:required(args.p_body,'Message',10000),internal})
      ticket.updated_at=now
      audit(internal?'Internal note added':'Public reply added',ticket.id,'',internal)
      if(!internal) for(const recipient of new Set([ticket.requester_id,...ticketAssignees(ticket).map(person => person.id)])) if(recipient!==actor.id) notify(recipient,ticket,'New ticket reply')
      break
    }
    case 'read_notifications':
      for (const item of notificationsFor(db, actor)) {
        if (item.read_at || (args.p_id && args.p_id !== item.id)) continue
        if (item.id.startsWith('deadline:') && !db.notifications.some(saved => saved.id === item.id)) db.notifications.push(item)
        item.read_at = now
      }
      break
    case 'delete_department':
    case 'delete_category': {
      administrator(actor)
      const department = name === 'delete_department'
      const collection = department ? db.departments : db.ticket_categories
      const item = collection.find(row => row.id === args.p_id)
      const noun = department ? 'Department' : 'Category'
      if (!item || item.archive) throw new Error(noun + ' unavailable.')
      const inUse = department
        ? db.profiles.some(profile => profile.department_id === item.id) || db.tickets.some(ticket => ticket.department_id === item.id)
        : db.tickets.some(ticket => ticket.category_id === item.id)
      if (inUse) throw new Error(noun + ' is in use. Update its references or mark it inactive.')
      const reason = archiveRecord(item)
      audit(noun + ' archived', null, item.name + ' · ' + reason)
      break
    }
    case 'manage_department':
    case 'manage_category': {
      administrator(actor)
      const noun=name==='manage_department'?'Department':'Category'
      const collection=name==='manage_department'?db.departments:db.ticket_categories
      const title=required(args.p_name,noun+' name',120)
      const existing=collection.find(item=>item.id===args.p_id)
      if(args.p_id&&(!existing||existing.archive)) throw new Error(noun+' unavailable.')
      if(collection.some(item=>item.id!==existing?.id&&item.name.toLowerCase()===title.toLowerCase())) throw new Error(noun+' name already exists.')
      if(existing) Object.assign(existing,{name:title,active:args.p_active===true})
      else collection.push({id:id(),name:title,active:args.p_active===true})
      audit(noun+' saved',null,title)
      break
    }
    case 'manage_profile': {
      administrator(actor)
      const existing=db.profiles.find(person=>person.id===args.p_id)
      if(args.p_id&&(!existing||existing.archive||existing.id===actor.id)) throw new Error('This account cannot be edited.')
      const role=str(args.p_role) as Role
      if(!Object.hasOwn(roles,role)) throw new Error('Select Admin or Staff.')
      const email = normalizeEmail(required(args.p_email ?? existing?.email, 'Email', 254))
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||db.profiles.some(person=>person.id!==existing?.id&&normalizeEmail(person.email)===email)) throw new Error('Enter a valid, unique email.')
      const active=args.p_active===true
      if (existing && (!active || role !== 'staff')) validateOwnerChange(db, existing.id)
      const submittedPassword = typeof args.p_password === 'string' ? args.p_password : ''
      const password = submittedPassword || existing?.password
      if(!password||password.length<12) throw new Error('Use at least 12 characters for the password.')
      const departmentProvided = Object.hasOwn(args, 'p_department')
      const department_id = departmentProvided ? str(args.p_department) || null : existing?.department_id ?? null
      if(departmentProvided&&department_id&&!db.departments.some(item=>item.id===department_id && !item.archive)) throw new Error('Select an existing department.')
      const updated:Account={id:existing?.id??id(),avatar_url:existing?.avatar_url,full_name:required(args.p_name,'Full name',120),email,role,department_id,active,password,created_at:existing?.created_at??now}
      if(existing) Object.assign(existing,updated)
      else db.profiles.push(updated)
      audit(existing?'Account updated':'Account created',null,email)
      result=updated.id
      break
    }
    case 'delete_profile': {
      administrator(actor)
      const account=db.profiles.find(person=>person.id===args.p_id)
      if (!account || account.archive || account.id === actor.id) throw new Error('This account cannot be archived.')
      validateOwnerChange(db, account.id)
      const reason = archiveRecord(account)
      audit('User archived', null, account.email + ' · ' + reason)
      break
    }
    case 'list_directory_archive': {
      administrator(actor)
      const entries: DirectoryArchiveEntry[] = []
      for (const kind of ['user', 'department', 'category'] as const) {
        const collection = kind === 'user' ? db.profiles : kind === 'department' ? db.departments : db.ticket_categories
        for (const item of collection) if (item.archive) entries.push({
          id: item.id, kind, name: 'full_name' in item ? item.full_name : item.name, archive: item.archive,
        })
      }
      return entries.sort((a, b) => b.archive.archived_at.localeCompare(a.archive.archived_at)) as T
    }
    case 'restore_directory_record': {
      administrator(actor)
      const kind = args.p_kind
      if (kind !== 'user' && kind !== 'department' && kind !== 'category') throw new Error('Select a directory record type.')
      const collection = kind === 'user' ? db.profiles : kind === 'department' ? db.departments : db.ticket_categories
      const item = collection.find(row => row.id === args.p_id && row.archive)
      if (!item?.archive) throw new Error('This archived record is unavailable.')
      item.active = item.archive.was_active
      delete item.archive
      const labels: Record<DirectoryKind, string> = { user: 'User', department: 'Department', category: 'Category' }
      audit(labels[kind] + ' restored', null, 'full_name' in item ? item.full_name : item.name)
      break
    }
    case 'manage_settings': {
      administrator(actor)
      const response=Number(args.p_response), resolution=Number(args.p_resolution)
      if(![response,resolution].every(hours=>Number.isInteger(hours)&&hours>=1&&hours<=8760)) throw new Error('Targets must be whole hours from 1 to 8760.')
      Object.assign(db.system_settings,{response_hours:response,resolution_hours:resolution,smart_assignment:args.p_smart===true})
      audit('System settings updated',null)
      break
    }
    default: throw new Error('Unknown workspace operation.')
  }
  writeWorkspace(db)
  if (['submit_ticket', 'edit_ticket', 'update_ticket_priority', 'change_ticket_status', 'archive_ticket', 'restore_ticket', 'delete_profile', 'delete_department', 'delete_category', 'restore_directory_record'].includes(name)) window.dispatchEvent(new Event(ticketChangedEvent))
  return result as T
}
