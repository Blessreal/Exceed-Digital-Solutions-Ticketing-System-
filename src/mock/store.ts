import { seedWorkspace, type MockData } from './data'

export const ticketChangedEvent = 'exceed:ticket-changed'
const databaseKey = 'exceed.mock.workspace.v1'

export function observeWorkspace(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === databaseKey || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

let initialWorkspace: MockData | undefined

export function hasSavedWorkspace() {
  return localStorage.getItem(databaseKey) !== null
}

export function readWorkspace(): MockData {
  const stored = localStorage.getItem(databaseKey)
  if (stored !== null) return JSON.parse(stored) as MockData

  // Keep fixtures stable until an explicit user action persists them.
  initialWorkspace ??= seedWorkspace()
  return structuredClone(initialWorkspace)
}

export function writeWorkspace(data:MockData) {
  localStorage.setItem(databaseKey,JSON.stringify(data))
}
