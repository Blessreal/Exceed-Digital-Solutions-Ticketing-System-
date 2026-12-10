import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env
assert.ok(url && key, 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.')
const roles = { admin: 'admin', head: 'head', support: 'support', employee: 'employee', employee2: 'employee' }
const accounts = {}
for (const [handle, role] of Object.entries(roles)) {
  const password = process.env['EXCEED_TEST_' + handle.toUpperCase() + '_PASSWORD']
  assert.ok(password, 'Set the demo password environment variable for ' + handle)
  const api = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await api.auth.signInWithPassword({ email: handle + '@exceed.example', password })
  assert.ifError(error)
  const profile = await api.from('profiles').select('*').eq('id', data.user.id).single()
  assert.ifError(profile.error)
  assert.equal(profile.data.role, role)
  assert.equal(profile.data.active, true)
  const tickets = await api.from('tickets').select('*').order('created_at', { ascending: false }).limit(100)
  assert.ifError(tickets.error)
  assert.ok(tickets.data.length)
  accounts[handle] = { api, profile: profile.data, tickets: tickets.data }
}
for (const handle of ['employee','employee2']) {
  const { api, profile, tickets } = accounts[handle]
  assert.ok(tickets.every(ticket => ticket.requester_id === profile.id))
  const foreignId = accounts[handle === 'employee' ? 'employee2' : 'employee'].tickets[0].id
  const foreign = await api.from('tickets').select('id').eq('id', foreignId)
  assert.ifError(foreign.error)
  assert.deepEqual(foreign.data, [])
  const notes = await api.from('ticket_comments').select('id').eq('internal', true)
  assert.ifError(notes.error)
  assert.deepEqual(notes.data, [])
  const notifications = await api.from('notifications').select('recipient_id')
  assert.ifError(notifications.error)
  assert.ok(notifications.data.every(row => row.recipient_id === profile.id))
  const denied = await api.rpc('staff_workload')
  assert.ok(denied.error)
}
assert.ok(accounts.head.tickets.every(ticket => ticket.department_id === accounts.head.profile.department_id))
assert.ok(accounts.support.tickets.every(ticket => ticket.assignee_id === accounts.support.profile.id))
assert.ok(accounts.admin.tickets.length > accounts.employee.tickets.length)
const adminNotes = await accounts.admin.api.from('ticket_comments').select('id').eq('internal', true)
assert.ifError(adminNotes.error)
assert.ok(adminNotes.data.length)
const anonymous = await createClient(url, key).from('tickets').select('id')
assert.ok(anonymous.error)
console.log('Supabase API smoke test passed for all four roles and anonymous access.')
