import { useSyncExternalStore } from 'react'
import { hostedWorkspace, supabaseClient, unwrap } from '../services/supabase'

export const availabilityLabels = {
  available: 'Available',
  busy: 'Busy',
  offline: 'Offline',
} as const
export type Availability = keyof typeof availabilityLabels

const prefix = 'exceed.availability.'
const changed = 'exceed:availability-changed'
const listeners = new Set<() => void>()
const defaultAvailability: Availability = 'available'
let hostedValues = new Map<string, Availability>()
let hostedTimer: number | undefined
let hostedRequest = 0

async function refreshHostedAvailability() {
  const request = ++hostedRequest
  try {
    const rows = unwrap(await supabaseClient().rpc('workspace_availability')) as { id: string; availability: Availability }[]
    if (request !== hostedRequest || !listeners.size) return
    hostedValues = new Map(rows.map(row => [row.id,row.availability]))
    notify()
  } catch {
    // Leave the last confirmed state visible during a transient outage.
  }
}

function notify() {
  listeners.forEach(listener => listener())
}

function storageChanged(event: StorageEvent) {
  if (event.key === null || event.key.startsWith(prefix)) notify()
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    if (hostedWorkspace) {
      void refreshHostedAvailability()
      hostedTimer = window.setInterval(refreshHostedAvailability, 10_000)
    } else {
      window.addEventListener('storage', storageChanged)
      window.addEventListener(changed, notify)
    }
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener(changed, notify)
      window.clearInterval(hostedTimer)
      hostedValues.clear()
      hostedRequest++
    }
  }
}

export function useAvailability(profileId: string) {
  return useSyncExternalStore(subscribe, () => {
    if (hostedWorkspace) return hostedValues.get(profileId) ?? 'offline'
    const stored = localStorage.getItem(prefix + profileId)
    if (stored === 'dnd') return 'busy'
    return stored && Object.hasOwn(availabilityLabels, stored) ? stored as Availability : defaultAvailability
  }, () => defaultAvailability)
}

export async function saveAvailability(profileId: string, availability: Availability) {
  if (hostedWorkspace) {
    unwrap(await supabaseClient().rpc('workspace_set_availability',{ value:availability }))
    hostedRequest++
    hostedValues.set(profileId,availability)
    notify()
    return
  }
  localStorage.setItem(prefix + profileId, availability)
  window.dispatchEvent(new Event(changed))
}
