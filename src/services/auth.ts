import * as browser from '../mock/auth'
import { hostedWorkspace, setHostedPersistence, supabaseClient, unwrap } from './supabase'

export type { Session } from '../mock/auth'
let hostedSession: browser.Session | null | undefined
export const getSession = (): browser.Session | null | undefined => hostedWorkspace ? hostedSession : browser.getSession()

export function observeSession(listener: () => void) {
  if (!hostedWorkspace) return browser.observeSession(listener)
  let client
  try { client = supabaseClient() } catch {
    hostedSession = null
    listener()
    return () => {}
  }
  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    hostedSession = session
    if (event === 'PASSWORD_RECOVERY' && location.pathname !== '/reset-password') location.assign('/reset-password')
    else listener()
  })
  return () => subscription.unsubscribe()
}

export async function signIn(email: string, password: string, remember: boolean) {
  if (!hostedWorkspace) return browser.signIn(email, password, remember)
  setHostedPersistence(remember)
  unwrap(await supabaseClient().auth.signInWithPassword({ email: browser.normalizeEmail(email), password }))
}

export async function signOut() {
  if (!hostedWorkspace) return browser.signOut()
  unwrap(await supabaseClient().auth.signOut({ scope: 'local' }))
}

export async function requestPasswordReset(email: string) {
  if (!hostedWorkspace) return
  unwrap(await supabaseClient().auth.resetPasswordForEmail(browser.normalizeEmail(email), {
    redirectTo: location.origin + '/reset-password',
  }))
}

export async function updatePassword(password: string) {
  if (!hostedWorkspace) return browser.updatePassword(password)
  unwrap(await supabaseClient().auth.updateUser({ password }))
}

export async function updateAccountName(fullName: string) {
  unwrap(await supabaseClient().auth.updateUser({ data: { full_name: fullName } }))
}

export async function changeAccountPassword(current: string, password: string) {
  if (!hostedWorkspace) return browser.changeAccountPassword(current, password)
  const client = supabaseClient()
  const { user } = unwrap(await client.auth.getUser())
  if (!user?.email) throw new Error('Sign in again to change your password.')
  unwrap(await client.auth.signInWithPassword({ email: user.email, password: current }))
  await updatePassword(password)
}

