import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { ArrowRight, Headphones, LockKeyhole, Workflow } from 'lucide-react'
import { client, single, supabase, type Profile } from './data'
import { ActionFeedback, Brand, Field, useAction } from './ui'

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    supabase.auth.getSession().then(({ error }) => { if (error) setError(error.message) })
    return () => subscription.unsubscribe()
  }, [])
  return { session, error }
}

export function profileFor(id: string) {
  return single<Profile>('profiles', 'id', id)
}

export function AuthScreen({ mode, session }: { mode: 'login' | 'forgot' | 'reset'; session: Session | null }) {
  const action = useAction()
  const navigate = useNavigate()
  if (mode === 'login' && session) return <Navigate to="/" replace/>
  const callbackError = new URLSearchParams(location.hash.slice(1)).get('error_description') ||
    new URLSearchParams(location.search).get('error_description')
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    await action.run(async () => {
      if (mode === 'forgot') {
        const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/reset-password' })
        if (error && error.status !== 400 && error.status !== 404) throw error
      } else if (mode === 'reset') {
        if (password !== form.get('confirmation')) throw new Error('Passwords must match.')
        const { error } = await client().auth.updateUser({ password })
        if (error) throw error
        navigate('/', { replace: true })
      } else {
        const { error } = await client().auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    }, mode === 'forgot' ? 'If the account exists, a reset link will arrive by email.' : '')
  }
  const heading = { login: 'Welcome back', forgot: 'Reset your password', reset: 'Set your password' }[mode]
  return <div className="auth-layout">
    <section className="auth-brand">
      <Brand light/>
      <div className="auth-story">
        <div className="auth-symbol"><Headphones size={35} strokeWidth={1.5}/></div>
        <h2>One Platform.<br/>Every Concern.<br/><em>Faster Resolution.</em></h2>
        <p>Submit support requests, manage assignments, and track every ticket through resolution.</p>
        <div className="auth-chips"><span><Workflow size={16}/>Ticket tracking</span><span><LockKeyhole size={16}/>Role-based access</span></div>
      </div>
      <footer>EXCEED TICKETING SYSTEM</footer>
    </section>
    <main className="auth-main">
      <div className="auth-card">
        <div className="mobile-brand"><Brand/></div>
        <h1>{heading}</h1>
        <p>{mode === 'login' ? 'Sign in to your Exceed workspace.' : mode === 'forgot' ? 'Enter your work email to receive a reset link.' : 'Choose a password for your Exceed account.'}</p>
        {!supabase && <div className="feedback notice" role="status">Supabase setup is required. Configure the project URL and publishable key to sign in.</div>}
        {callbackError && <div className="feedback error" role="alert">{callbackError}</div>}
        {mode === 'reset' && !session ? <Link className="button primary mt-5" to="/forgot-password">Request a new reset link</Link> :
          <form onSubmit={handle} className="form-stack mt-7">
            {mode !== 'reset' && <Field label="Work email"><input name="email" type="email" placeholder="you@company.com" autoComplete="email" required/></Field>}
            {mode !== 'forgot' && <Field label={mode === 'reset' ? 'New password' : 'Password'}><input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="Enter your password" minLength={mode === 'reset' ? 12 : undefined} required/></Field>}
            {mode === 'reset' && <Field label="Confirm password"><input name="confirmation" type="password" autoComplete="new-password" minLength={12} required/></Field>}
            {mode === 'login' && <Link className="text-link self-end" to="/forgot-password">Forgot password?</Link>}
            <ActionFeedback action={action}/>
            <button type="submit" className="button primary auth-submit" disabled={!supabase || action.pending}>
              {action.pending ? 'Please wait…' : { login: 'Sign in', forgot: 'Send reset link', reset: 'Save password' }[mode]}<ArrowRight size={17}/>
            </button>
          </form>}
        {mode !== 'login' && <Link className="text-link mt-6 inline-block" to="/login">Back to sign in</Link>}
      </div>
    </main>
  </div>
}
