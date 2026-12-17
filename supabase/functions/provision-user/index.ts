import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
const origins = (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean)

Deno.serve(async request => {
  const origin = request.headers.get('Origin')
  const headers = {
    'Access-Control-Allow-Origin': origin && origins.includes(origin) ? origin : origins[0] ?? 'null',
    'Access-Control-Allow-Headers': corsHeaders['Access-Control-Allow-Headers'],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
  const reply = (body: object, status: number) => Response.json(body, { status, headers })
  if (origin && !origins.includes(origin)) return reply({ error: 'Origin unavailable' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply({ error: 'Method unavailable' }, 405)
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required' }, 401)
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: { user }, error: authError } = await service.auth.getUser(token)
  if (authError || !user) return reply({ error: 'Authentication required' }, 401)
  const { data: actor, error: profileError } = await service.from('profiles').select('id,full_name,role,active').eq('id', user.id).maybeSingle()
  if (profileError) return reply({ error: 'Unable to verify administrator access' }, 500)
  if (!actor?.active || actor.role !== 'admin') return reply({ error: 'Administrator access required' }, 403)
  const body = await request.json().catch(() => null)
  if (body?.p_operation === 'cleanup_attachments') {
    const { data: pending, error: queueError } = await service.from('workspace_storage_cleanup')
      .select('object_path').order('queued_at').limit(100)
    if (queueError) return reply({ error: 'Could not read the attachment cleanup queue.' }, 500)
    const paths = pending.map(row => row.object_path)
    if (paths.length) {
      const removed = await service.storage.from('ticket-attachments').remove(paths)
      if (removed.error) return reply({ error: 'Could not remove queued attachment files.' }, 500)
      const completed = await service.from('workspace_storage_cleanup').delete().in('object_path', paths)
      if (completed.error) return reply({ error: 'Could not acknowledge hosted attachment cleanup.' }, 500)
    }
    const { data: accounts, error: accountQueueError } = await service.from('workspace_auth_cleanup')
      .select('profile_id').order('queued_at').limit(100)
    if (accountQueueError) return reply({ error: 'Could not read the account cleanup queue.' }, 500)
    for (const { profile_id } of accounts) {
      const removed = await service.auth.admin.deleteUser(profile_id)
      if (removed.error && removed.error.status !== 404) return reply({ error: 'Could not remove a queued Auth account.' }, 500)
      const completed = await service.from('workspace_auth_cleanup').delete().eq('profile_id', profile_id)
      if (completed.error) return reply({ error: 'Could not acknowledge hosted account cleanup.' }, 500)
    }
    return reply({ removed: paths.length + accounts.length }, 200)
  }
  const email = typeof body?.p_email === 'string' ? body.p_email.trim().toLowerCase() : ''
  const fullName = typeof body?.p_name === 'string' ? body.p_name.trim() : ''
  const password = typeof body?.p_password === 'string' ? body.p_password : ''
  const target = typeof body?.p_id === 'string' ? body.p_id : null
  const role = body?.p_role
  const active = body?.p_active
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !fullName || fullName.length > 120) {
    return reply({ error: 'Enter a valid email and full name' }, 400)
  }
  if ((role !== 'admin' && role !== 'staff') || typeof active !== 'boolean' ||
    ((!target || password) && password.length < 12)) {
    return reply({ error: 'Select a role and use a password of at least 12 characters for new credentials' }, 400)
  }
  const scoped = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  })
  const guard = await scoped.rpc('workspace_account_guard', { target, next_role: role, enabled: active })
  if (guard.error) return reply({ error: guard.error.message }, 400)

  const changes = { email, email_confirm: true, ...(password ? { password } : {}), user_metadata: { full_name: fullName } }
  const { data, error } = target
    ? await service.auth.admin.updateUserById(target, changes)
    : await service.auth.admin.createUser(changes)
  if (error || !data.user) return reply({ error: error?.message ?? 'Auth account provisioning failed' }, 400)
  const saved = await service.from('profiles').update({ full_name: fullName, email, role, active })
    .eq('id', data.user.id).is('archived_at',null).select('id').single()
  if (saved.error) return reply({ error: 'Auth saved the account but its workspace profile needs administrator reconciliation.' }, 500)
  const audit = await service.from('activity_logs').insert({
    actor_id: actor.id, actor_name: actor.full_name, action: target ? 'Account updated' : 'Account created', details: email, internal: true,
  })
  return reply({ id: data.user.id, auditRecorded: !audit.error }, target ? 200 : 201)
})
