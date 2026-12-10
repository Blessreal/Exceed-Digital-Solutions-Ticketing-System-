import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Bell, Building2, ChartNoAxesCombined, ClipboardList, LayoutDashboard, LogOut, Menu, Plus, Settings, ShieldCheck, Ticket, UsersRound, X } from 'lucide-react'
import { AuditLog, Departments, SystemSettings, Users } from './admin'
import { AuthScreen, profileFor, useSession } from './auth'
import { Dashboard } from './dashboard'
import { client, roles, type Profile, type Role } from './data'
import { TicketDetail } from './detail'
import { NotificationItems, Notifications, useNotifications } from './notifications'
import { Reports } from './reports'
import { NewTicket, Tickets } from './tickets'
import { ActionFeedback, Brand, Empty, ErrorBox, Loading, QueryState, useAction, useQuery } from './ui'
import './style.css'

const homes: Record<Role, string> = { admin: '/admin/dashboard', support: '/support/dashboard', head: '/department/dashboard', employee: '/employee/dashboard' }
const workspace = [
  { label: 'Tickets', to: '/tickets', icon: Ticket },
  { label: 'Reports', to: '/reports', icon: ChartNoAxesCombined },
  { label: 'Notifications', to: '/notifications', icon: Bell },
]
const administration = [
  { label: 'Users', to: '/admin/users', icon: UsersRound },
  { label: 'Departments', to: '/admin/departments', icon: Building2 },
  { label: 'Activity log', to: '/admin/activity', icon: ClipboardList },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
]

function SignOut({ className = 'button secondary' }: { className?: string }) {
  const action = useAction()
  return <><ActionFeedback action={action}/><button className={className} disabled={action.pending} onClick={() => action.run(async () => {
    const { error } = await client().auth.signOut({ scope: 'local' })
    if (error) throw error
  })}><LogOut size={17}/> Sign out</button></>
}

function App() {
  const { session, error } = useSession()
  if (session === undefined && !error) return <Loading/>
  if (error && session === undefined) return <div className="p-6"><ErrorBox message={error}/><button className="button secondary mt-4" onClick={() => location.reload()}>Retry session</button></div>
  return <Routes>
    <Route path="/login" element={<AuthScreen key="login" mode="login" session={session ?? null}/>}/>
    <Route path="/forgot-password" element={<AuthScreen key="forgot" mode="forgot" session={session ?? null}/>}/>
    <Route path="/reset-password" element={<AuthScreen key="reset" mode="reset" session={session ?? null}/>}/>
    <Route path="/*" element={session ? <Protected key={session.user.id} id={session.user.id}/> : <Navigate to="/login" replace/>}/>
  </Routes>
}

function Protected({ id }: { id: string }) {
  const query = useQuery(() => profileFor(id), [id])
  return <QueryState query={query}>{profile => profile.active ? <Shell profile={profile}/> : <div className="account-block">
    <Brand/><ShieldCheck size={34}/><h1>Account inactive</h1><p>Contact an administrator to activate your account.</p><SignOut/>
  </div>}</QueryState>
}

function Shell({ profile }: { profile: Profile }) {
  const [menu, setMenu] = useState(false)
  const [bell, setBell] = useState(false)
  const { pathname } = useLocation()
  const notifications = useNotifications(profile.id + pathname)
  useEffect(() => {
    setMenu(false)
    setBell(false)
    window.scrollTo(0,0)
  }, [pathname])
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setBell(false); setMenu(false) } }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  const unread = notifications.data?.filter(item => !item.read_at).length ?? 0
  const initials = profile.full_name.split(/\s+/).filter(Boolean).slice(0,2).map(value => value[0]).join('').toUpperCase()
  const admin = profile.role === 'admin'
  const employee = profile.role === 'employee'
  const home = homes[profile.role]
  const navigation = [{ label: 'Dashboard', to: home, icon: LayoutDashboard }, ...workspace.map(item => item.to === '/tickets' && employee ? { ...item, label: 'My tickets' } : item)]
  return <div className="shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    {menu && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar ' + (menu ? 'sidebar-open' : '')}>
      <div className="sidebar-brand"><Link to={home}><Brand light/></Link><button type="button" aria-label="Close navigation" className="mobile-close" onClick={() => setMenu(false)}><X size={21}/></button></div>
      <nav aria-label="Main navigation">
        <p>WORKSPACE</p>
        {navigation.map(({ label, to, icon: Icon }) => <NavLink to={to} end={to === '/tickets'} key={to}><Icon size={19}/>{label}{to === '/notifications' && unread > 0 && <small>{unread}</small>}</NavLink>)}
        {employee && <NavLink to="/tickets/new"><Plus size={19}/> Submit a ticket</NavLink>}
        {admin && <><p>ADMINISTRATION</p>{administration.map(({ label, to, icon: Icon }) => <NavLink to={to} key={to}><Icon size={19}/>{label}</NavLink>)}</>}
      </nav>
      <div className="sidebar-footer"><SignOut className="sidebar-signout"/></div>
    </aside>
    <div className="shell-body">
      <header className="topbar">
        <button className="button icon-button secondary mobile-menu" aria-label="Open navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu size={21}/></button>
        <span className="topbar-label">Support Workspace</span>
        <div className="topbar-actions">
          <div className="relative">
            <button className="button icon-button secondary bell-button" aria-label={'Notifications, ' + unread + ' unread'} aria-expanded={bell} aria-controls="notification-dropdown" onClick={() => { if (!bell) notifications.reload(); setBell(!bell) }}>
              <Bell size={19}/>{unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
            </button>
            {bell && <div className="notification-dropdown panel" id="notification-dropdown">
              <div className="panel-heading"><h2>Notifications</h2><Link className="text-link" to="/notifications" onClick={() => setBell(false)}>View all</Link></div>
              <QueryState query={notifications}>{items => <div onClick={event => { if ((event.target as HTMLElement).closest('a')) setBell(false) }}><NotificationItems items={items} reload={notifications.reload} compact/></div>}</QueryState>
            </div>}
          </div>
          <div className="topbar-user"><span className="avatar">{initials}</span><span><strong>{profile.full_name}</strong><small>{roles[profile.role]}</small></span></div>
        </div>
      </header>
      <main id="main-content" className="content">
        <Routes>
          <Route path="/" element={<Navigate to={home} replace/>}/>
          <Route path={home} element={<Dashboard profile={profile}/>}/>
          <Route path="/tickets" element={<Tickets profile={profile}/>}/>
          <Route path="/tickets/new" element={employee ? <NewTicket profile={profile}/> : <Navigate to="/tickets" replace/>}/>
          <Route path="/tickets/:id" element={<TicketDetail key={pathname} profile={profile}/>}/>
          <Route path="/reports" element={<Reports/>}/>
          <Route path="/notifications" element={<Notifications query={notifications}/>}/>
          {admin && <>
            <Route path="/admin/users" element={<Users profile={profile}/>}/>
            <Route path="/admin/departments" element={<Departments/>}/>
            <Route path="/admin/activity" element={<AuditLog/>}/>
            <Route path="/admin/settings" element={<SystemSettings/>}/>
          </>}
          <Route path="*" element={<div className="panel p-6"><Empty text="This page is unavailable for your account."/><Link className="text-link" to={home}>Return to dashboard</Link></div>}/>
        </Routes>
      </main>
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>)
