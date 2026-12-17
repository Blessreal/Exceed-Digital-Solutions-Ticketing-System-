import { assignedTo, openTicket, ticketAssignees } from '../lib/service-desk'
import { requireAccount } from './auth'
import type { MockData } from './data'
import { canSeeSpace, permissionFor, spaceColors, spaceIcons, spacePermissions, type SpacePermission, type TeamGroup } from '../lib/spaces'
import { spacesFor, ticketSpace } from './space-model'
import { readWorkspace, ticketChangedEvent, writeWorkspace } from './store'

function adminWorkspace() {
  const actor = requireAccount()
  if (actor.role !== 'admin') throw new Error('Administrator access is required.')
  return { actor, db: readWorkspace() }
}

function requireSpace(db: MockData, id: string) {
  const space = spacesFor(db).find(item => item.id === id)
  if (!space) throw new Error('This Space is unavailable.')
  return space
}

function nameFor(value: string) {
  const name = value.trim()
  if (!name || name.length > 60 || name.toLowerCase() === 'unassigned') throw new Error('Enter a valid name between 1 and 60 characters.')
  return name
}

export async function saveSpace(input: {
  id?: string; name: string; description: string; memberIds: string[]
  icon: string; color: string; isPrivate: boolean; permission: SpacePermission
}) {
  const { actor, db } = adminWorkspace()
  const spaces = spacesFor(db)
  const existing = input.id ? requireSpace(db, input.id) : undefined
  const name = nameFor(input.name)
  if (spaces.some(item => item.id !== existing?.id && item.name.toLowerCase() === name.toLowerCase())) throw new Error('A Space with this name already exists.')
  const description = input.description.trim()
  if (description.length > 240) throw new Error('Use 240 characters or fewer for the description.')
  const profiles = new Map(db.profiles.map(person => [person.id, person]))
  const memberIds = [...new Set(input.memberIds)]
  if (memberIds.some(id => !existing?.memberIds.includes(id) && (!profiles.get(id)?.active || profiles.get(id)?.role !== 'staff'))) {
    throw new Error('Select eligible active staff to add to the Space.')
  }
  if (existing && db.tickets.some(ticket => ticketSpace(db, ticket)?.id === existing.id &&
      !ticket.archived_at && openTicket(ticket) && ticketAssignees(ticket).some(person =>
        existing.memberIds.includes(person.id) && !memberIds.includes(person.id)))) {
    throw new Error('Reassign active group tickets before removing their assignees from this Space.')
  }
  const icon = spaceIcons.find(item => item === input.icon) ?? 'layers'
  const color = spaceColors.find(item => item === input.color) ?? 'stream'
  const permission = Object.hasOwn(spacePermissions, input.permission) ? input.permission : 'edit'
  const space: TeamGroup = { ...existing, id: existing?.id ?? crypto.randomUUID(), creatorId: existing?.creatorId ?? actor.id,
    name, description, memberIds, icon, color, permission, isPrivate: input.isPrivate, private: undefined }
  db.teamGroups = existing ? spaces.map(item => item.id === space.id ? space : item) : [...spaces, space]
  const previous = existing?.memberIds ?? []
  const added = memberIds.filter(id => !previous.includes(id))
  const removed = previous.filter(id => !memberIds.includes(id))
  if (added.length || removed.length) {
    const names = (ids: string[]) => ids.map(id => profiles.get(id)?.full_name ?? id).join(', ')
    const details = [space.name, added.length ? 'Added ' + names(added) : '', removed.length ? 'Removed ' + names(removed) : ''].filter(Boolean).join(' · ')
    db.activity_logs.push({ id: crypto.randomUUID(), ticket_id: null, action: 'Space members updated', actor_name: actor.full_name,
      created_at: new Date().toISOString(), details })
  }
  writeWorkspace(db)
  window.dispatchEvent(new Event(ticketChangedEvent))
  return space
}

export async function spaceAction(id: string, action: 'duplicate' | 'archive' | 'restore' | 'delete') {
  const { actor, db } = adminWorkspace()
  const space = requireSpace(db, id)
  const spaces = spacesFor(db)
  if (action === 'duplicate') {
    const newId = crypto.randomUUID()
    const stem = space.name.slice(0, 47)
    let name = stem + ' copy'
    for (let n = 2; spaces.some(item => item.name.toLowerCase() === name.toLowerCase()); n++) name = stem + ' copy ' + n
    const folders = (space.folders ?? []).map(folder => ({ ...folder, id: crypto.randomUUID() }))
    const folderIds = new Map((space.folders ?? []).map((folder, index) => [folder.id, folders[index].id]))
    const lists = (space.lists ?? []).map(list => ({
      ...list, id: crypto.randomUUID(),
      folderId: list.folderId ? folderIds.get(list.folderId) ?? null : null,
    }))
    db.teamGroups = [...spaces, {
      ...space, id: newId, name, creatorId: actor.id, archived: false,
      archived_at: undefined, archived_by: undefined, archive_reason: undefined, folders, lists,
    }]
    writeWorkspace(db)
    return newId
  }
  if (action === 'delete') {
    if (db.tickets.some(ticket => ticket.space_id === id)) throw new Error('Move the tickets to another Space before deleting this Space.')
    db.teamGroups = spaces.filter(item => item.id !== id)
  } else {
    space.archived = action === 'archive'
    if (space.archived) {
      space.archived_at = new Date().toISOString()
      space.archived_by = actor.id
    } else {
      delete space.archived_at
      delete space.archived_by
      delete space.archive_reason
    }
  }
  writeWorkspace(db)
}

export async function saveSpaceItem(input: { spaceId: string; kind: 'folder' | 'list'; id?: string; folderId?: string; name: string }) {
  const { db } = adminWorkspace()
  const space = requireSpace(db, input.spaceId)
  const name = nameFor(input.name)
  const id = input.id ?? crypto.randomUUID()
  if (input.kind === 'folder') {
    const folders = space.folders ?? []
    if (input.id && !folders.some(item => item.id === id)) throw new Error('This Folder is unavailable.')
    if (folders.some(item => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) throw new Error('A Folder with this name already exists.')
    space.folders = input.id ? folders.map(item => item.id === id ? { ...item, name } : item) : [...folders, { id, name }]
  } else {
    const lists = space.lists ?? []
    const existing = lists.find(item => item.id === id)
    if (input.id && !existing) throw new Error('This List is unavailable.')
    const folderId = existing?.folderId ?? input.folderId ?? null
    if (folderId && !space.folders?.some(item => item.id === folderId)) throw new Error('This Folder is unavailable.')
    if (lists.some(item => item.id !== id && item.folderId === folderId && item.name.toLowerCase() === name.toLowerCase())) throw new Error('A List with this name already exists here.')
    space.lists = existing ? lists.map(item => item.id === id ? { ...item, name } : item) : [...lists, { id, name, folderId }]
  }
  writeWorkspace(db)
  return id
}

export async function deleteSpaceItem(spaceId: string, kind: 'folder' | 'list', id: string) {
  const { db } = adminWorkspace()
  const space = requireSpace(db, spaceId)
  if (kind === 'folder') {
    space.folders = space.folders?.filter(item => item.id !== id)
    const usedNames = new Set((space.lists ?? []).filter(item => item.folderId === null).map(item => item.name.toLowerCase()))
    for (const list of space.lists ?? []) if (list.folderId === id) {
      const stem = list.name.slice(0, 48)
      for (let index = 2; usedNames.has(list.name.toLowerCase()); index++) list.name = stem + ' ' + index
      usedNames.add(list.name.toLowerCase())
      list.folderId = null
    }
  } else {
    space.lists = space.lists?.filter(item => item.id !== id)
    for (const ticket of db.tickets) if (ticket.space_id === spaceId && ticket.space_list_id === id) delete ticket.space_list_id
  }
  writeWorkspace(db)
}

export async function moveSpaceTicket(spaceId: string, ticketId: string, listId: string) {
  const actor = requireAccount()
  const db = readWorkspace()
  const space = requireSpace(db, spaceId)
  const ticket = db.tickets.find(item => ticketSpace(db, item)?.id === spaceId && item.id === ticketId && !item.archived_at)
  if (!ticket || space.archived || !canSeeSpace(space, actor) ||
      (actor.role !== 'admin' && (permissionFor(space) !== 'full-edit' || !assignedTo(ticket, actor.id)))) {
    throw new Error('You cannot organize this ticket.')
  }
  if (!space.lists?.some(item => item.id === listId)) throw new Error('Select a valid List.')
  ticket.space_list_id = listId
  writeWorkspace(db)
}

export async function publicSpaceComments(ticketId: string) {
  const actor = requireAccount()
  const db = readWorkspace()
  const ticket = db.tickets.find(item => item.id === ticketId)
  const space = ticket && !ticket.archived_at ? ticketSpace(db, ticket) : undefined
  if (!space || space.archived || !canSeeSpace(space, actor)) throw new Error('This ticket is outside your Space access.')
  return db.ticket_comments.filter(item => item.ticket_id === ticketId && !item.internal)
    .map(item => ({ id: item.id, body: String(item.body ?? ''), actor_name: String(item.actor_name ?? '') }))
}
