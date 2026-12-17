import type { Ticket } from './service-desk'

const timeZone = 'Asia/Manila'
const dateTimeFormatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone })
const shortDayFormatter = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone })
const dueDateFormatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone })
const dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone })
const monthFormatter = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone })
const inputFormatter = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone })

export const shortDayLabel = (value: string) => shortDayFormatter.format(new Date(value))
export const dateLabel = (value: string) => dateTimeFormatter.format(new Date(value))
export const manilaDay = (date: Date | string) => dayFormatter.format(new Date(date))
export const manilaDateTimeInput = (date: Date | string) => inputFormatter.format(new Date(date)).replace(' ', 'T')

export function resolutionDueLabel(ticket: Pick<Ticket, 'resolution_due_at' | 'resolution_date_only'>) {
  return ticket.resolution_date_only ? dueDateFormatter.format(new Date(ticket.resolution_due_at)) : dateLabel(ticket.resolution_due_at)
}

export function taskDeadline(date: unknown, time: unknown, now = new Date()) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a valid due date.')
  const dateOnly = time == null || time === ''
  if (!dateOnly && (typeof time !== 'string' || !/^\d{2}:\d{2}$/.test(time))) throw new Error('Enter a valid due time.')
  const clock = dateOnly ? '23:59' : time
  const instant = Date.parse(date + 'T' + clock + (dateOnly ? ':59.999' : '') + '+08:00')
  if (!Number.isFinite(instant) || manilaDateTimeInput(new Date(instant)) !== date + 'T' + clock) {
    throw new Error('Enter a valid due date and time.')
  }
  if (date < manilaDay(now)) throw new Error('Choose today or a future date.')
  return { resolution_due_at: new Date(instant).toISOString(), resolution_date_only: dateOnly }
}

export function monthKey(date: Date) {
  return monthFormatter.formatToParts(date)
    .filter(part => part.type === 'year' || part.type === 'month').map(part => part.value).join('-')
}
