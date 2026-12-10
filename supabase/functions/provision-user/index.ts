import { createClient } from 'npm:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const origins = (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173').split(',').map(value => value.trim())

Deno.serve(async request => {
  const origin = request.headers.get('Origin')
  const headers = {
    'Access-Control-Allow-Origin': origin && origins.includes(origin) ? origin : origins[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
  const reply = (body: object, status: number) => Response.json(body, { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { headers })
  if (request.method !== 'POST') return reply({ error: 'Method unavailable' }, 405)
  if (origin && !origins.includes(origin)) return reply({ error: 'Origin unavailable' }, 403)
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required' }, 401)
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: { user }, error: authError } = await service.auth.getUser(token)
  if (authError || !user) return reply({ error: 'Authentication required' }, 401)
  const { data: actor } = await service.from('profiles').select('id,full_name,role,active').eq('id', user.id).maybeSingle()
  if (!actor?.active || actor.role !== 'admin') return reply({ error: 'Administrator access required' }, 403)
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !fullName || fullName.length > 120) {
    return reply({ error: 'Enter a valid email and full name' }, 400)
  }
  const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName }, redirectTo: origins[0] + '/reset-password',
  })
  if (error) return reply({ error: error.message }, 400)
  const audit = await service.from('activity_logs').insert({
    actor_id: actor.id, actor_name: actor.full_name, action: 'User invited', details: email,
  })
  return reply({ id: data.user.id, auditRecorded: !audit.error }, 201)
})
