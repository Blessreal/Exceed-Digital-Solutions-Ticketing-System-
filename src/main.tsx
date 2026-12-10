import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { ArrowRightLeft, Bell, Building2, ChartNoAxesCombined, ChevronDown, ChevronRight, ClipboardList, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, ShieldCheck, Ticket, UsersRound, X } from 'lucide-react'
import { AuditLog, Departments, SystemSettings, Users } from './admin'
import { AuthScreen, profileFor, useSession } from './auth'
import { Dashboard } from './dashboard'
import { client, roles, type Profile, type Role } from './data'
import { demoProfiles, localDemo } from './demo'
import { TicketDetail } from './detail'
import { NotificationItems, Notifications, useNotifications } from './notifications'
import { Reports } from './reports'
import { NewTicket, Tickets } from './tickets'
import { ActionFeedback, Brand, Empty, ErrorBox, Loading, QueryState, ToastViewport, useAction, useQuery } from './ui'
import { CommandPalette, ThemeToggle } from './workspace'
import { Assignments } from './assignments'
import './style.css'
import './premium.css'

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

function DemoApp() {
  const key = 'exceed.local-demo.signed-in'
  const [signedIn, setSignedIn] = useState(() => sessionStorage.getItem(key) === 'yes')
  const [role,setRole] = useState<Role>('admin')
  return <Routes>
    <Route path="/login" element={<AuthScreen mode="login" session={null} demoSignedIn={signedIn} onDemoSignIn={() => {
      sessionStorage.setItem(key, 'yes')
      setSignedIn(true)
    }}/>}/>
    <Route path="/*" element={signedIn ? <Shell key={role} profile={demoProfiles[role]} onDemoRole={setRole} onDemoSignOut={() => {
      sessionStorage.removeItem(key)
      setSignedIn(false)
      setRole('admin')
    }}/> : <Navigate to="/login" replace/>}/>
  </Routes>
}

function Protected({ id }: { id: string }) {
  const query = useQuery(() => profileFor(id), [id])
  return <QueryState query={query}>{profile => profile.active ? <Shell profile={profile}/> : <div className="account-block">
    <Brand/><ShieldCheck size={34}/><h1>Account inactive</h1><p>Contact an administrator to activate your account.</p><SignOut/>
  </div>}</QueryState>
}

function Shell({ profile, onDemoSignOut, onDemoRole }: { profile: Profile; onDemoSignOut?: () => void; onDemoRole?: (role:Role)=>void }) {
  const demo = Boolean(onDemoSignOut)
  const [menu, setMenu] = useState(false)
  const [bell, setBell] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('exceed.sidebar') === 'collapsed')
  const [command, setCommand] = useState(false)
  const [account, setAccount] = useState(false)
  const { pathname } = useLocation()
  const notifications = useNotifications(profile.id + pathname, !demo)
  useEffect(() => {
    setMenu(false)
    setBell(false)
    setAccount(false)
    setCommand(false)
    window.scrollTo(0,0)
  }, [pathname])
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setBell(false); setMenu(false); setAccount(false) }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommand(value => !value)
        setBell(false)
        setAccount(false)
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  const unread = notifications.data?.filter(item => !item.read_at).length ?? 0
  const initials = profile.full_name.split(/\s+/).filter(Boolean).slice(0,2).map(value => value[0]).join('').toUpperCase()
  const admin = !demo && profile.role === 'admin'
  const employee = profile.role === 'employee'
  const canCreate = employee && !demo
  const home = homes[profile.role]
  const navigation = [{ label: 'Overview', to: home, icon: LayoutDashboard }, ...workspace.filter(item => !demo || item.to === '/tickets' || item.to === '/reports').map(item => item.to === '/tickets' && employee ? { ...item, label: 'My tickets' } : item)]
  if (admin) navigation.splice(2,0,{ label:'Assignments',to:'/assignments',icon:ArrowRightLeft })
  const commands = [...navigation,...(admin?administration:[]),...(canCreate?[{ label:'Create ticket',to:'/tickets/new',icon:Plus }]:[])]
  const breadcrumb = pathname===home ? 'Overview' : pathname==='/tickets/new' ? 'New ticket' : pathname.startsWith('/tickets/') ? 'Ticket details' : commands.find(item=>item.to===pathname)?.label ?? 'Workspace'
  const logout = onDemoSignOut ? <button className="sidebar-signout" onClick={onDemoSignOut}><LogOut size={17}/> Sign out</button> : <SignOut className="sidebar-signout"/>
  return <div className={'shell premium-shell '+(collapsed?'is-collapsed':'')}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    {menu && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar ' + (menu ? 'sidebar-open' : '')}>
      <div className="sidebar-brand"><Link to={home} title="EXCEED home"><Brand light/></Link><button type="button" aria-label="Close navigation" className="mobile-close" onClick={() => setMenu(false)}><X size={21}/></button></div>
      <details className="workspace-selector"><summary title="Current workspace"><span className="workspace-symbol"><Building2 size={16}/></span><span><strong>Service Operations</strong><small>{demo?'Demo workspace':roles[profile.role]}</small></span><ChevronDown size={14}/></summary>
        <div className="workspace-popup">{onDemoRole?(Object.entries(roles) as [Role,string][]).map(([role,label])=><Link key={role} to={homes[role]} onClick={()=>onDemoRole(role)}>{label}{role===profile.role&&<span>Current</span>}</Link>):<Link to={home}>Service Operations <span>Current</span></Link>}</div>
      </details>
      <nav aria-label="Main navigation">
        <p>WORKSPACE</p>
        {navigation.map(({ label, to, icon: Icon }) => <NavLink to={to} end={to === '/tickets'} key={to} title={label} aria-label={label}><Icon size={18}/><span>{label}</span>{to === '/notifications' && unread > 0 && <small>{unread}</small>}</NavLink>)}
        {canCreate && <NavLink to="/tickets/new" title="Submit a ticket"><Plus size={18}/><span>Submit a ticket</span></NavLink>}
        {admin && <><p>ADMINISTRATION</p>{administration.map(({ label, to, icon: Icon }) => <NavLink to={to} key={to} title={label} aria-label={label}><Icon size={18}/><span>{label}</span></NavLink>)}</>}
      </nav>
      <div className="sidebar-footer"><div className="sidebar-profile"><span className="avatar">{initials}</span><span><strong>{profile.full_name}</strong><small>{roles[profile.role]}</small></span></div>{logout}</div>
    </aside>
    <div className="shell-body">
      <header className="topbar">
        <button className="button icon-button secondary mobile-menu" aria-label="Open navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu size={21}/></button>
        <button className="button secondary icon-button desktop-collapse" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} title={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={()=>{
          localStorage.setItem('exceed.sidebar',collapsed?'expanded':'collapsed')
          setCollapsed(!collapsed)
        }}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button>
        <nav className="top-breadcrumb" aria-label="Breadcrumb"><Link to={home}>Workspace</Link><ChevronRight size={13}/><span aria-current="page">{breadcrumb}</span></nav>
        <div className="topbar-actions">
          <button className="global-search" aria-label="Search workspace" onClick={()=>{setCommand(true);setBell(false);setAccount(false)}}><Search size={17}/><span>Search workspace</span><kbd>Ctrl K</kbd></button>
          {canCreate && <Link to="/tickets/new" className="button primary quick-create" aria-label="Create ticket"><Plus size={17}/><span>Create ticket</span></Link>}
          <ThemeToggle/>
          {!demo && <div className="relative">
            <button className="button icon-button secondary bell-button" aria-label={'Notifications, ' + unread + ' unread'} aria-expanded={bell} aria-controls="notification-dropdown" onClick={() => { if (!bell) notifications.reload(); setBell(!bell); setAccount(false) }}>
              <Bell size={19}/>{unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
            </button>
            {bell && <div className="notification-dropdown panel" id="notification-dropdown">
              <div className="panel-heading"><h2>Notifications</h2><Link className="text-link" to="/notifications" onClick={() => setBell(false)}>View all</Link></div>
              <QueryState query={notifications}>{items => <div onClick={event => { if ((event.target as HTMLElement).closest('a')) setBell(false) }}><NotificationItems items={items} reload={notifications.reload} compact/></div>}</QueryState>
            </div>}
          </div>}
          <div className="relative"><button className="account-trigger" aria-label="Account menu" aria-expanded={account} onClick={()=>{setAccount(!account);setBell(false)}}><span className="avatar">{initials}</span><ChevronDown size={14}/></button>
            {account && <div className="account-popup panel"><div><strong>{profile.full_name}</strong><small>{profile.email}</small></div>{logout}</div>}
          </div>
        </div>
      </header>
      <main id="main-content" className="content">
        {demo && <div className="demo-notice"><span className="demo-indicator"/> Demo workspace · Sample ticket data</div>}
        {demo ? <Routes>
          <Route path={home} element={<Dashboard profile={profile} demo/>}/>
          <Route path="/tickets" element={<Tickets profile={profile} demo/>}/>
          <Route path="/tickets/:id" element={<TicketDetail key={pathname} profile={profile} demo/>}/>
          <Route path="/reports" element={<Reports demoProfile={profile}/>}/>
          <Route path="*" element={<Navigate to={home} replace/>}/>
        </Routes> : <Routes>
          <Route path="/" element={<Navigate to={home} replace/>}/>
          <Route path={home} element={<Dashboard profile={profile}/>}/>
          <Route path="/tickets" element={<Tickets profile={profile}/>}/>
          <Route path="/tickets/new" element={employee ? <NewTicket profile={profile}/> : <Navigate to="/tickets" replace/>}/>
          <Route path="/tickets/:id" element={<TicketDetail key={pathname} profile={profile}/>}/>
          <Route path="/reports" element={<Reports/>}/>
          <Route path="/notifications" element={<Notifications query={notifications}/>}/>
          {admin && <>
            <Route path="/assignments" element={<Assignments/>}/>
            <Route path="/admin/users" element={<Users profile={profile}/>}/>
            <Route path="/admin/departments" element={<Departments/>}/>
            <Route path="/admin/activity" element={<AuditLog/>}/>
            <Route path="/admin/settings" element={<SystemSettings/>}/>
          </>}
          <Route path="*" element={<div className="panel p-6"><Empty text="This page is unavailable for your account."/><Link className="text-link" to={home}>Return to dashboard</Link></div>}/>
        </Routes>}
      </main>
    </div>
    {command && <CommandPalette profile={profile} links={commands} close={()=>setCommand(false)} demo={demo}/>}
  </div>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter>{localDemo ? <DemoApp/> : <App/>}<ToastViewport/></BrowserRouter>)
