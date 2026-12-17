import type { Status } from '../../lib/service-desk'

export type InboxPreferences = { autoArchive: boolean; archived: string[]; restored: string[]; snoozed: Record<string, number> }

function preferenceKey(profileId: string) { return 'exceed.inbox.triage.' + profileId }

export function readInboxPreferences(profileId: string): InboxPreferences {
  const fallback = { autoArchive: false, archived: [], restored: [], snoozed: {} }
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(preferenceKey(profileId)) ?? '{}') }
  } catch {
    return fallback
  }
}

export function writeInboxPreferences(profileId: string, value: InboxPreferences) {
  localStorage.setItem(preferenceKey(profileId), JSON.stringify(value))
}

export function isInboxArchived(preferences: InboxPreferences, id: string, status?: Status) {
  return preferences.archived.includes(id) ||
    (preferences.autoArchive && !preferences.restored.includes(id) && (status === 'Resolved' || status === 'Closed'))
}

export function restoreInboxItem(profileId: string, id: string) {
  const preferences = readInboxPreferences(profileId)
  const snoozed = { ...preferences.snoozed }
  delete snoozed[id]
  const next = { ...preferences, archived: preferences.archived.filter(item => item !== id),
    restored: [...new Set([...preferences.restored, id])], snoozed }
  writeInboxPreferences(profileId, next)
  return next
}
