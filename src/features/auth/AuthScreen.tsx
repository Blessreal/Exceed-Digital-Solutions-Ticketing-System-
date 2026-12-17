import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { getSession, observeSession, requestPasswordReset, signIn, updatePassword, type Session } from '../../services/auth'
import { hostedWorkspace } from '../../services/supabase'
import { hostedRpc } from '../../services/hosted-workspace'
import { ArrowRight, Eye, EyeOff, Headphones, LockKeyhole, Mail, Workflow } from 'lucide-react'
import { single } from '../../services/workspace'
import { type Profile } from '../../lib/service-desk'
import { ActionFeedback, Brand, Field } from '../../components/ui'
import { useAction } from '../../lib/async-state'
import exceedLogo from '../../assets/exceed-digital-solutions.png'
import './login.css'

const networkPoints = [[17,-3],[39,9],[67,-5],[91,17],[52,33],[33,54],[94,50],[74,72],[41,91],[81,106],[108,91]]
const networkEdges = [[0,1],[1,2],[1,3],[1,4],[3,4],[3,6],[4,5],[4,6],[5,7],[5,8],[6,7],[7,8],[7,9],[7,10],[8,9],[9,10]]

function LoginBranding() {
  return <aside className="exceed-login-branding" aria-label="About the EXCEED workspace">
    <div className="exceed-login-network" aria-hidden="true">{networkEdges.map(([start,end]) => {
      const [x,y] = networkPoints[start]
      const [nextX,nextY] = networkPoints[end]
      const dx = nextX-x
      const dy = nextY-y
      return <span key={start+'-'+end} style={{ left: x+'%', top: y+'%', width: Math.hypot(dx,dy)+'%', transform: 'rotate('+Math.atan2(dy,dx)+'rad)' }}/>
    })}{networkPoints.map(([x,y]) => <i key={x+'-'+y} style={{left:x+'%',top:y+'%'}}/>)}</div>
    <p className="exceed-login-kicker">Secure workspace</p>
    <span className="exceed-login-monogram" aria-hidden="true">X</span>
    <div className="exceed-login-story">
      <p className="exceed-login-tagline">One platform. Clear progress.</p>
      <h2>Move beyond <span>the expected.</span></h2>
      <p>A focused digital workspace built to make every ticket, update, and resolution visible, organized, and meaningful.</p>
    </div>
  </aside>
}

export function useSession() {
  const [session,setSession] = useState(getSession)
  useEffect(()=>observeSession(()=>setSession(getSession())),[])
  return session
}

export async function profileFor(id: string) {
  if (!hostedWorkspace) return single<Profile>('profiles', 'id', id)
  const profile = await hostedRpc<Profile | null>('workspace_self_profile')
  if (!profile || profile.id !== id) throw new Error('Ask an administrator to provision your workspace profile.')
  return profile
}

export function AuthScreen({ mode, session }: {
  mode: 'login' | 'forgot' | 'reset'; session: Session | null
}) {
  const action = useAction()
  const [visible,setVisible] = useState(false)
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
      if (mode === 'forgot') return requestPasswordReset(email)
      if (mode === 'reset') {
        if (password !== form.get('confirmation')) throw new Error('Passwords must match.')
        await updatePassword(password)
        navigate('/', { replace: true })
      } else {
        await signIn(email,password,form.has('remember'))
      }
    }, mode === 'forgot' ? hostedWorkspace ? 'If the account exists, a password recovery email was requested.'
      : 'Ask an administrator to reset your local account password. Email is unavailable in this workspace.' : '')
  }
  if (mode === 'login') return <div className="exceed-login">
    <main className="exceed-login-panel">
      <header><img className="exceed-login-logo" src={exceedLogo} alt="EXCEED Digital Solutions"/></header>
      <div className="exceed-login-content">
        <p className="exceed-login-portal">Service Operations Portal</p>
        <h1>Welcome <span>back.</span></h1>
        <p className="exceed-login-intro">Enter your assigned credentials to continue to your workspace.</p>
        {callbackError && <div className="feedback error" role="alert">{callbackError}</div>}
        <form className="exceed-login-form" onSubmit={handle}>
          <label htmlFor="login-email">Email address</label>
          <div className="exceed-login-input"><Mail size={19} aria-hidden="true"/><input id="login-email" name="email" type="email" placeholder="name@company.com" autoComplete="email" required/></div>
          <label htmlFor="auth-password">Password</label>
          <div className="exceed-login-input"><LockKeyhole size={19} aria-hidden="true"/><input id="auth-password" name="password" type={visible?'text':'password'} placeholder="Enter your password" autoComplete="current-password" required/>
            <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?'Hide':'Show'}</button>
          </div>
          <ActionFeedback action={action}/>
          <button className="exceed-login-submit" type="submit" disabled={action.pending} aria-busy={action.pending}>
            {action.pending?'Please wait…':'Sign in securely'}<span><ArrowRight size={18} aria-hidden="true"/></span>
          </button>
          <div className="exceed-login-options"><label><input type="checkbox" name="remember" defaultChecked/> Remember me</label><Link to="/forgot-password">Forgot password?</Link></div>
        </form>
      </div>
      <footer>© {new Date().getFullYear()} EXCEED Digital Solutions.</footer>
    </main>
    <LoginBranding/>
  </div>
  const heading = { forgot: 'Reset your password', reset: 'Set your password' }[mode]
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
    <main className="auth-main">
      <div className="auth-card">
        <div className="mobile-brand"><Brand/></div>
        <h1>{heading}</h1>
        <p>{mode === 'forgot' ? 'Enter your work email for recovery instructions.' : 'Choose a password for your Exceed account.'}</p>
        {callbackError && <div className="feedback error" role="alert">{callbackError}</div>}
        {mode === 'reset' && !session ? <Link className="button primary mt-5" to="/forgot-password">Request a new reset link</Link> :
          <form onSubmit={handle} className="form-stack mt-7">
            {mode !== 'reset' && <Field label="Work email"><input name="email" type="email" placeholder="you@company.com" autoComplete="email" required/></Field>}
            {mode !== 'forgot' && <div className="field"><label htmlFor="auth-password">New password</label><div className="password-field"><input id="auth-password" name="password" type={visible?'text':'password'} autoComplete="new-password" placeholder="Enter your password" minLength={12} required/><button type="button" className="button icon-button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></div>}
            {mode === 'reset' && <Field label="Confirm password"><input name="confirmation" type="password" autoComplete="new-password" minLength={12} required/></Field>}
            <ActionFeedback action={action}/>
            <button type="submit" className="button primary auth-submit" disabled={action.pending}>
              {action.pending ? 'Please wait…' : { forgot: 'Show recovery instructions', reset: 'Save password' }[mode]}<ArrowRight size={17}/>
            </button>
          </form>}
        <Link className="text-link mt-6 inline-block" to="/login">Back to sign in</Link>
      </div>
    </main>
  </div>
}
