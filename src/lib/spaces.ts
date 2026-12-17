import type { Profile } from './service-desk'

export type SpacePermission = 'full-edit' | 'edit' | 'comment' | 'view'
export type SpaceFolder = { id: string; name: string }
export type SpaceList = { id: string; name: string; folderId: string | null }
export type TeamGroup = {
  id: string; name: string; description: string; memberIds: string[]
  icon?: string; color?: string; creatorId?: string; isPrivate?: boolean; private?: boolean; permission?: SpacePermission; archived?: boolean
  archived_at?: string; archived_by?: string; archive_reason?: string
  folders?: SpaceFolder[]; lists?: SpaceList[]
}

export const spaceIcons = ['layers', 'briefcase', 'code', 'sparkles'] as const
export const spaceColors = ['stream', 'blue', 'violet', 'green', 'amber'] as const
export const spacePermissions: Record<SpacePermission, { label: string; help: string }> = {
  'full-edit': { label: 'Full Edit', help: 'Staff can work on assigned tickets, reply publicly, and organize their tickets into Lists.' },
  edit: { label: 'Edit', help: 'Staff can work on assigned tickets and reply publicly.' },
  comment: { label: 'Comment', help: 'Staff can read tickets and reply publicly.' },
  view: { label: 'View Only', help: 'Staff can read tickets.' },
}

export const permissionFor = (space: TeamGroup) => space.permission ?? 'edit'
export const isPrivateSpace = (space: TeamGroup) => space.isPrivate ?? space.private ?? false

// Staff Space browsing stays membership-based. Private Spaces never grant discovery access.
export const canSeeSpace = (space: TeamGroup, actor: Pick<Profile, 'id' | 'role' | 'active'>) =>
  actor.active && (actor.role === 'admin' || (!space.archived && space.memberIds.includes(actor.id)))


export const canReadInternal = (space: TeamGroup | undefined, actor: Pick<Profile, 'role'>) =>
  actor.role === 'admin' || !space || ['edit', 'full-edit'].includes(permissionFor(space))
