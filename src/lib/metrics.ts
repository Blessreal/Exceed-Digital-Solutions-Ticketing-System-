import { type Ticket } from './service-desk'

export function grouped<T>(rows: T[], get: (row: T) => string) {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const name = get(row)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function averageResolution(tickets: Ticket[]) {
  const resolved = tickets.filter(ticket=>ticket.resolved_at)
  return resolved.length ? (resolved.reduce((sum,ticket)=>sum + Date.parse(ticket.resolved_at!) - Date.parse(ticket.created_at),0)/resolved.length/3600000).toFixed(1)+' h' : '—'
}
