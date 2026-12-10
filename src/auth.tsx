import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { ArrowRight, Eye, EyeOff, Headphones, LockKeyhole, Workflow } from 'lucide-react'
import { client, sessionPreference, single, supabase, type Profile } from './data'
import { demoProfile, validDemoLogin } from './demo'
import { ActionFeedback, Brand, Field, useAction } from './ui'
import { ThemeToggle } from './workspace'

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

export function AuthScreen({ mode, session, onDemoSignIn, demoSignedIn = false }: {
  mode: 'login' | 'forgot' | 'reset'; session: Session | null
  onDemoSignIn?: () => void; demoSignedIn?: boolean
}) {
  const action = useAction()
  const [visible,setVisible] = useState(false)
  const navigate = useNavigate()
  if (mode === 'login' && (session || demoSignedIn)) return <Navigate to="/" replace/>
  const callbackError = new URLSearchParams(location.hash.slice(1)).get('error_description') ||
    new URLSearchParams(location.search).get('error_description')
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    await action.run(async () => {
      if (onDemoSignIn) {
        if (!await validDemoLogin(email, password)) throw new Error('Incorrect demo email or password.')
        onDemoSignIn()
      } else if (mode === 'forgot') {
        const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/reset-password' })
        if (error && error.status !== 400 && error.status !== 404) throw error
      } else if (mode === 'reset') {
        if (password !== form.get('confirmation')) throw new Error('Passwords must match.')
        const { error } = await client().auth.updateUser({ password })
        if (error) throw error
        navigate('/', { replace: true })
      } else {
        const remember = sessionStorage.getItem(sessionPreference)
        sessionStorage.setItem(sessionPreference, form.has('remember')?'yes':'no')
        const { error } = await client().auth.signInWithPassword({ email, password })
        if (error) {
          if (remember===null) sessionStorage.removeItem(sessionPreference)
          else sessionStorage.setItem(sessionPreference,remember)
          throw error
        }
      }
    }, mode === 'forgot' ? 'If the account exists, a reset link will arrive by email.' : '')
  }
  const heading = { login: 'Welcome back', forgot: 'Reset your password', reset: 'Set your password' }[mode]
  return <div className="auth-layout">
    <section className="auth-brand">
      <Brand light/>
      <div className="auth-story">
        <div className="auth-symbol"><Headphones size={35} strokeWidth={1.5}/></div>
        <h2>Support that <em>moves work forward.</em></h2>
        <p>Every Request. Every Resolution. One Workspace.</p>
        <div className="auth-chips"><span><Workflow size={16}/>Ticket tracking</span><span><LockKeyhole size={16}/>Role-based access</span></div>
      </div>
      <footer>EXCEED · SERVICE OPERATIONS</footer>
    </section>
    <main className="auth-main"><div className="auth-theme"><ThemeToggle/></div>
      <div className="auth-card">
        <div className="mobile-brand"><Brand/></div>
        <h1>{heading}</h1>
        <p>{mode === 'login' ? 'Sign in to your Exceed workspace.' : mode === 'forgot' ? 'Enter your work email to receive a reset link.' : 'Choose a password for your Exceed account.'}</p>
        {onDemoSignIn ? <div className="feedback notice" role="status">Local demo · Sign in as {demoProfile.email} to preview the administrator dashboard.</div> :
          !supabase && <div className="feedback notice" role="status">Supabase setup is required. Configure the project URL and publishable key to sign in.</div>}
        {callbackError && <div className="feedback error" role="alert">{callbackError}</div>}
        {mode === 'reset' && !session ? <Link className="button primary mt-5" to="/forgot-password">Request a new reset link</Link> :
          <form onSubmit={handle} className="form-stack mt-7">
            {mode !== 'reset' && <Field label="Work email"><input name="email" type="email" placeholder="you@company.com" autoComplete="email" required/></Field>}
            {mode !== 'forgot' && <div className="field"><label htmlFor="auth-password">{mode === 'reset' ? 'New password' : 'Password'}</label><div className="password-field"><input id="auth-password" name="password" type={visible?'text':'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="Enter your password" minLength={mode === 'reset' ? 12 : undefined} required/><button type="button" className="button icon-button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></div>}
            {mode === 'reset' && <Field label="Confirm password"><input name="confirmation" type="password" autoComplete="new-password" minLength={12} required/></Field>}
            {mode === 'login' && !onDemoSignIn && <div className="flex flex-wrap items-center justify-between gap-3"><label className="check"><input type="checkbox" name="remember" defaultChecked/>Remember me</label><Link className="text-link" to="/forgot-password">Forgot password?</Link></div>}
            <ActionFeedback action={action}/>
            <button type="submit" className="button primary auth-submit" disabled={(!supabase && !onDemoSignIn) || action.pending}>
              {action.pending ? 'Please wait…' : { login: 'Sign in', forgot: 'Send reset link', reset: 'Save password' }[mode]}<ArrowRight size={17}/>
            </button>
          </form>}
        {mode !== 'login' && <Link className="text-link mt-6 inline-block" to="/login">Back to sign in</Link>}
      </div>
    </main>
  </div>
}
