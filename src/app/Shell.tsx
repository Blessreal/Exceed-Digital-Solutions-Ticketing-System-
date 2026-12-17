import { useDropdownDismiss } from '../lib/dropdown-dismiss'
import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Bell, Blocks, ChartNoAxesCombined, ChevronDown, ChevronRight, ClipboardList, Inbox as InboxIcon, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings, Tags, Ticket, UsersRound, X } from 'lucide-react'
import { AuditLog, Directory, SystemSettings, Users } from '../features/admin/Administration'
import { Dashboard } from '../features/dashboard/Dashboard'
import { StaffHome } from '../features/dashboard/StaffHome'
import { signOut } from '../services/auth'
import { type Profile, type Role } from '../lib/service-desk'
import { TicketDetail } from '../features/tickets/TicketDetail'
import { NotificationItems, useNotifications } from '../features/notifications/Notifications'
import { Inbox } from '../features/notifications/Inbox'
import { Reports } from '../features/reports/Reports'
import { NewTicket } from '../features/tickets/NewTicket'
import { Tickets } from '../features/tickets/Tickets'
import { Spaces, spaceHref, type SpaceGroup } from '../features/spaces/Spaces'
import { SpacesSidebar } from '../features/spaces/SpacesSidebar'
import { SpaceChangeDialog, type SpaceChange } from '../features/spaces/SpaceChangeDialog'
import { SpaceDialog } from '../features/spaces/SpaceDialog'
import { spaceQueues } from '../services/workspace'
import { Avatar } from '../components/Overview'
import { ActionFeedback, Brand, Empty, QueryState } from '../components/ui'
import { useAction, useQuery } from '../lib/async-state'
import { CommandPalette } from './CommandPalette'
import { Archived, ProfileDialog, ProfileMenu, type ProfileDialogKind } from './ProfileMenu'
import { AvailabilityDot } from '../components/AvailabilityAvatar'
import { availabilityLabels, saveAvailability, useAvailability } from '../lib/availability'
import { ThemeToggle } from '../components/ThemeToggle'

const homes: Record<Role, string> = { admin: '/admin/dashboard', staff: '/support/dashboard' }
const workspace = [
  { label: 'Inbox', to: '/inbox', icon: InboxIcon },
  { label: 'Individual Ticket', to: '/tickets', icon: Ticket },
  { label: 'Spaces', to: '/spaces', icon: Blocks },
]
const administration = [
  { label: 'Users', to: '/admin/users', icon: UsersRound },
  { label: 'Categories', to: '/admin/categories', icon: Tags },
  { label: 'Reports', to: '/reports', icon: ChartNoAxesCombined },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
]

export function SignOut({ className = 'button secondary' }: { className?: string } = {}) {
  const action = useAction()
  return <><ActionFeedback action={action}/><button className={className} disabled={action.pending} onClick={() => action.run(async () => {
    await signOut()
  })}><LogOut size={17}/> Sign out</button></>
}

export function Shell({ profile, saveName }: { profile: Profile; saveName: (name: string) => Promise<string> }) {
  const [menu, setMenu] = useState(false)
  const [bell, setBell] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('exceed.sidebar') === 'collapsed')
  const [command, setCommand] = useState(false)
  const [creating, setCreating] = useState(false)
  const [account, setAccount] = useState(false)
  const availability = useAvailability(profile.id)
  const availabilityAction = useAction()
  const dismissAccount = useDropdownDismiss<HTMLDivElement>(() => setAccount(false), account)
  const dismissBell = useDropdownDismiss<HTMLDivElement>(() => setBell(false), bell)
  const [profileDialog, setProfileDialog] = useState<ProfileDialogKind>()
  const [groupEditor, setGroupEditor] = useState<{ group?: SpaceGroup }>()
  const [spaceChange, setSpaceChange] = useState<SpaceChange>()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const notifications = useNotifications(profile.id + pathname)
  const spaces = useQuery(spaceQueues, [profile.id, pathname], true)
  const space = spaces.data?.[0]
  useEffect(() => {
    setMenu(false)
    setBell(false)
    setAccount(false)
    setCommand(false)
    window.scrollTo(0,0)
  }, [pathname])
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (document.querySelector('.create-ticket-dialog[open], .profile-dialog[open]')) return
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
  const admin = profile.role === 'admin'
  const staff = profile.role === 'staff'
  const canCreate = admin
  const home = homes[profile.role]
  const navigation = [{ label: staff ? 'Home' : 'Overview', to: home, icon: LayoutDashboard }, ...workspace.map(item => staff && item.to === '/tickets' ? { ...item, label: 'My Tickets' } : item)]
  const links = [...navigation, ...(admin ? administration : []), { label: 'Activity Log', to: admin ? '/admin/activity' : '/activity', icon: ClipboardList }]
  const openCreate = () => { setCreating(true); setCommand(false); setBell(false); setAccount(false) }
  const breadcrumb = pathname===home ? 'Overview' : pathname.startsWith('/tickets/') ? 'Ticket details' : pathname === '/archived' ? 'Archived' : links.find(item=>item.to===pathname)?.label ?? 'Workspace'
  return <div className={'shell premium-shell '+(collapsed?'is-collapsed':'')}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    {menu && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar ' + (menu ? 'sidebar-open' : '')}>
      <div className="sidebar-brand"><Link to={home} title="EXCEED home"><Brand light/></Link><button type="button" aria-label="Close navigation" className="mobile-close" onClick={() => setMenu(false)}><X size={21}/></button></div>
      <nav aria-label="Main navigation">
        <p>WORKSPACE</p>
        {navigation.map(({ label, to, icon: Icon }) => {
          if (to === '/spaces') return <SpacesSidebar key={to} space={space} onNavigate={() => setMenu(false)}/>
          const inboxUnread = to === '/inbox' && unread > 0
          return <NavLink to={to} end={to === '/tickets' || to === '/inbox'} key={to} title={label}
            className={inboxUnread ? 'inbox-nav-unread' : undefined} aria-label={inboxUnread ? `Inbox, ${unread} unread` : label}>
            <Icon size={18}/><span>{label}</span>
            {inboxUnread && <i className="inbox-unread-dot" aria-hidden="true"/>}
            {inboxUnread && <small aria-hidden="true">{unread}</small>}
          </NavLink>
        })}
        {admin && <><p>ADMINISTRATION</p>{administration.map(({ label, to, icon: Icon }) => <NavLink to={to} key={to} title={label} aria-label={label}><Icon size={18}/><span>{label}</span></NavLink>)}</>}
      </nav>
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
          <ThemeToggle/>
          <div {...dismissBell} className="relative">
            <button className="button icon-button secondary bell-button" aria-label={'Inbox, ' + unread + ' unread'} aria-expanded={bell} aria-controls="notification-dropdown" onClick={() => { if (!bell) notifications.reload(); setBell(!bell); setAccount(false) }}>
              <Bell size={19}/>{unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
            </button>
            {bell && <div className="notification-dropdown panel" id="notification-dropdown">
              <div className="panel-heading"><h2>Inbox</h2><Link className="text-link" to="/inbox" onClick={() => setBell(false)}>Open Inbox</Link></div>
              <QueryState query={notifications}>{items => <div onClick={event => { if ((event.target as HTMLElement).closest('a')) setBell(false) }}><NotificationItems items={items} reload={notifications.reload} compact/></div>}</QueryState>
            </div>}
          </div>
          <div {...dismissAccount} className="relative"><button className="account-trigger" aria-label={'Account menu, ' + availabilityLabels[availability]} title={availabilityLabels[availability]} aria-expanded={account} aria-controls={account ? 'profile-menu' : undefined} onClick={()=>{setAccount(!account);setBell(false)}}>
            <span className="account-avatar-status"><Avatar name={profile.full_name} photo={profile.avatar_url}/><AvailabilityDot availability={availability}/></span>
            <span className="account-trigger-name">{profile.full_name}</span><ChevronDown size={14}/>
          </button>
            {account && <ProfileMenu profile={profile} availability={availability}
              availabilityFeedback={<ActionFeedback action={availabilityAction}/>} availabilityPending={availabilityAction.pending}
              onAvailabilityChange={value => void availabilityAction.run(() => saveAvailability(profile.id, value))}
              close={() => setAccount(false)}
              openDialog={kind => { setAccount(false); setProfileDialog(kind) }} signOut={<SignOut className="account-signout"/>}/>}
          </div>
        </div>
      </header>
      <main id="main-content" className="content">
          <Routes>
          <Route path="/" element={<Navigate to={home} replace/>}/>
          <Route path={home} element={admin ? <Dashboard profile={profile}/> : <StaffHome profile={profile} notifications={notifications}/>}/>
          <Route path="/tickets" element={<Tickets profile={profile} createTicket={canCreate ? openCreate : undefined}/>}/>
          <Route path="/spaces" element={<Spaces profile={profile} query={spaces} addGroup={admin ? () => setGroupEditor({}) : undefined} createTicket={canCreate ? openCreate : undefined} editGroup={group => setGroupEditor({ group })}/>}/>
          <Route path="/teams" element={<Navigate to={'/spaces' + search} replace/>}/>
          <Route path="/tickets/new" element={<Navigate to="/tickets" replace/>}/>
          <Route path="/tickets/:id" element={<TicketDetail key={pathname} profile={profile}/>}/>
          <Route path="/departments" element={<Navigate to={home} replace/>}/>
          <Route path="/admin/departments" element={<Navigate to={home} replace/>}/>
          <Route path="/reports" element={admin ? <Reports/> : <Navigate to={home} replace/>}/>
          <Route path="/inbox" element={<Inbox query={notifications} profileId={profile.id}/>}/>
          <Route path="/archived" element={<Archived profile={profile} inbox={notifications}/>}/>
          {!admin && <Route path="/activity" element={<AuditLog personal/>}/>}
          <Route path="/notifications" element={<Navigate to="/inbox" replace/>}/>
          {admin && <>
            <Route path="/admin/users" element={<Users profile={profile}/>}/>
            <Route path="/admin/categories" element={<Directory/>}/>
            <Route path="/admin/activity" element={<AuditLog/>}/>
            <Route path="/admin/settings" element={<SystemSettings/>}/>
          </>}
          <Route path="*" element={<div className="panel p-6"><Empty text="This page is unavailable for your account."/><Link className="text-link" to={home}>Return to dashboard</Link></div>}/>
        </Routes>
      </main>
    </div>
    {profileDialog && <ProfileDialog kind={profileDialog} profile={profile} saveName={saveName} close={() => setProfileDialog(undefined)}/>}
    {command && <CommandPalette profile={profile} links={links} createTicket={canCreate ? openCreate : undefined} close={()=>setCommand(false)}/>}
    {canCreate && creating && <NewTicket profile={profile} kind={pathname === '/spaces' ? 'group' : 'individual'} initialList={pathname === '/spaces' ? new URLSearchParams(search).get('list') ?? undefined : undefined} initialSpace={pathname === '/spaces' ? new URLSearchParams(search).get('group') ?? undefined : undefined} close={() => setCreating(false)}/>}
    {admin && groupEditor && <SpaceDialog group={groupEditor.group} openAction={change => { setGroupEditor(undefined); setSpaceChange(change) }} close={() => setGroupEditor(undefined)} saved={id => {
      setGroupEditor(undefined)
      spaces.reload()
      setMenu(false)
      navigate(spaceHref(id))
    }}/>}
    {admin && spaceChange && <SpaceChangeDialog change={spaceChange} close={() => setSpaceChange(undefined)} saved={target => {
      setSpaceChange(undefined)
      spaces.reload()
      if (target) navigate(target)
    }}/>}
  </div>
}
