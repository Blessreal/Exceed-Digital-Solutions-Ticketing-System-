import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
export const sessionPreference = 'exceed.remember-session'
export const supabase = url && key && /^https?:\/\//.test(url) ? createClient(url, key, {
  auth: { storage: {
    getItem: key => sessionStorage.getItem(key) ?? localStorage.getItem(key),
    setItem: (key, value) => {
      const remember = sessionStorage.getItem(sessionPreference) !== 'no'
      const primary = remember ? localStorage : sessionStorage
      const secondary = remember ? sessionStorage : localStorage
      primary.setItem(key,value)
      secondary.removeItem(key)
    },
    removeItem: key => { sessionStorage.removeItem(key); localStorage.removeItem(key) },
  } },
}) : null

export const roles = { admin: 'Administrator', support: 'Support Staff', head: 'Department Head', employee: 'Employee / Requester' }
export type Role = keyof typeof roles
export const statuses = ['Open', 'Assigned', 'In Progress', 'On Hold', 'Resolved', 'Closed'] as const
export const priorities = ['Low', 'Medium', 'High', 'Critical'] as const
export type Status = typeof statuses[number]
export type Priority = typeof priorities[number]
export type Department = { id: string; name: string; active: boolean }
export type Profile = { id: string; full_name: string; email: string; role: Role; department_id: string | null; active: boolean; created_at?: string }
export type Ticket = {
  id: string; number: string; subject: string; description: string; requester_id: string; requester_name: string
  requester_email: string; department_id: string; department_name: string; category_id: string; category_name: string
  priority: Priority; status: Status; assignee_id: string | null; assignee_name: string | null; created_at: string
  updated_at: string; responded_at: string | null; resolved_at: string | null; response_due_at: string; resolution_due_at: string
}
export type Notification = { id: string; ticket_id: string; title: string; message: string; created_at: string; read_at: string | null }
export type Settings = { allow_reopen: boolean; response_hours: number; resolution_hours: number; smart_assignment: boolean }
export type Staff = { id: string; full_name: string; active_count: number }
export type Activity = { id: string; ticket_id: string | null; action: string; details: string; actor_name: string; created_at: string }

export const dateLabel = (value: string) => new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
}).format(new Date(value))
export const openTicket = (ticket: Ticket) => !['Resolved', 'Closed'].includes(ticket.status)
export const overdue = (ticket: Ticket) => openTicket(ticket) && Date.parse(ticket.resolution_due_at) < Date.now()
export const responseOverdue = (ticket: Ticket) => openTicket(ticket) && !ticket.responded_at && Date.parse(ticket.response_due_at) < Date.now()
export const errorText = (error: unknown) => typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error)

export function client() {
  if (!supabase) throw new Error('Connect a Supabase project first.')
  return supabase
}

export async function records<T>(table: string, filter?: [string, string], sort = 'id') {
  const result: T[] = []
  const size = 500
  for (let start = 0; ; start += size) {
    let query = client().from(table).select('*').order(sort, { ascending: false })
    if (sort !== 'id') query = query.order('id')
    if (filter) query = query.eq(...filter)
    const { data, error } = await query.range(start, start + size - 1)
    if (error) throw error
    result.push(...data as T[])
    if (data.length < size) return result
  }
}

export async function single<T>(table: string, column: string, value: string | boolean) {
  const { data, error } = await client().from(table).select('*').eq(column, value).single()
  if (error) throw error
  return data as T
}

export async function rpc<T = void>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await client().rpc(name, args)
  if (error) throw error
  return data as T
}

export function allowedTransitions(ticket: Ticket, role: Role, settings: Settings): Status[] {
  if (role !== 'admin' && role !== 'support') return []
  switch (ticket.status) {
    case 'Assigned': return ['In Progress']
    case 'In Progress': return ['On Hold', 'Resolved']
    case 'On Hold': return ['In Progress', 'Resolved']
    case 'Resolved': return role === 'admin' ? settings.allow_reopen ? ['Closed', 'Open'] : ['Closed'] : []
    case 'Closed': return role === 'admin' && settings.allow_reopen ? ['Open'] : []
    default: return []
  }
}
