import { availabilityLabels, useAvailability, type Availability } from '../lib/availability'
import { Avatar } from './Overview'

export function AvailabilityDot({ availability, announce = false }: { availability: Availability; announce?: boolean }) {
  const label = availabilityLabels[availability]
  return <span className="availability-dot" data-status={availability} aria-hidden={!announce}
    role={announce ? 'img' : undefined} aria-label={announce ? label : undefined} title={announce ? label : undefined}/>
}

export function AvailabilityAvatar({ id, name, photo, mini }: { id: string; name: string; photo?: string; mini?: boolean }) {
  const availability = useAvailability(id)
  return <span className="account-avatar-status">
    <Avatar name={name} photo={photo} mini={mini}/>
    <AvailabilityDot availability={availability} announce/>
  </span>
}
