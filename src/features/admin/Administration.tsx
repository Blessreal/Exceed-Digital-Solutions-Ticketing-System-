import { useState, type FormEvent } from 'react'
import { Copy, Eye, EyeOff, Pencil, Plus, ShieldCheck, Sparkles, Trash2, UserCheck, UserMinus, UserPlus, UsersRound } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ActivityRows, Avatar, Breakdown, StatCards } from '../../components/Overview'
import { grouped } from '../../lib/metrics'
import { records, rpc, single } from '../../services/workspace'
import { dateLabel } from '../../lib/dates'
import { roles, type Activity, type Department, type DirectoryKind, type Profile, type Role, type Settings } from '../../lib/service-desk'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { Modal } from '../../components/Modal'

function DirectoryActions({ name, edit, remove, pending }: { name: string; edit: () => void; remove: () => void; pending: boolean }) {
  return <div className="directory-actions">
    <button type="button" className="button secondary" aria-label={'Edit ' + name} onClick={edit} disabled={pending}><Pencil size={14} aria-hidden="true"/> Edit</button>
    <button type="button" className="button secondary directory-delete" aria-label={'Delete ' + name} onClick={remove} disabled={pending}><Trash2 size={14} aria-hidden="true"/> Delete</button>
  </div>
}

export function Users({ profile }: { profile: Profile }) {
  const [params,setParams] = useSearchParams()
  const search=params.get('search')??''
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [invite, setInvite] = useState(false)
  const [archive, setArchive] = useState<Profile>()
  const [selected, setSelected] = useState<string>()
  const query = useQuery(async () => {
    const users = await records<Profile>('profiles')
    return { users: users.sort((a,b) => a.full_name.localeCompare(b.full_name)) }
  }, [], true)
  return <>
    <Title title="Users" description="Create staff accounts and manage workspace access." actions={
      <button className="button primary" onClick={() => { setInvite(!invite); setSelected(undefined) }}><UserPlus size={17}/> Add staff</button>}/>
    <QueryState query={query}>{({ users }) => {
      const editing = users.find(user => user.id === selected)
      const visible = users.filter(user => (!role || user.role === role) && (!status || user.active === (status === 'active')) &&
        [user.email,user.full_name].some(value => value.toLowerCase().includes(search.trim().toLowerCase())))
      return <div className="space-y-5">
        <StatCards items={[
          {label:'Total Users',value:users.length,note:'Directory accounts',icon:UsersRound},
          {label:'Active Users',value:users.filter(user=>user.active).length,note:'Can access the workspace',icon:UserCheck,tone:'green'},
          {label:'Inactive Users',value:users.filter(user=>!user.active).length,note:'Deactivated accounts',icon:UserMinus,tone:'amber'},
          {label:'Administrators',value:users.filter(user=>user.role==='admin').length,note:'Accounts with admin role',icon:ShieldCheck,tone:'violet'},
        ]}/>
        {archive && <ArchiveDirectoryDialog id={archive.id} name={archive.full_name} kind="user" close={() => setArchive(undefined)} saved={() => {
          setArchive(undefined); query.reload()
        }}/> }
        {invite && <Modal title="Add staff" close={()=>setInvite(false)}><UserForm onSaved={() => { query.reload(); setInvite(false); setSelected(undefined) }} onCancel={() => setInvite(false)}/></Modal>}
        {!invite && editing && <Modal title={'Edit ' + editing.full_name} close={()=>setSelected(undefined)}><UserForm key={editing.id} user={editing} onSaved={() => { query.reload(); setSelected(undefined) }} onCancel={() => setSelected(undefined)}/></Modal>}
        <Panel title="Role distribution"><Breakdown data={grouped(users,user=>roles[user.role])}/></Panel>
        <Panel title="User directory"><div className="filters">
          <Field label="Search users"><input value={search} onChange={event => setParams(event.target.value?{search:event.target.value}:{},{replace:true})} placeholder="Name or email"/></Field>
          <Field label="Role"><select value={role} onChange={event => setRole(event.target.value)}><option value="">All roles</option><RoleOptions/></select></Field>
          <Field label="Status"><select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
        </div>
        {visible.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th className="directory-actions-cell">Actions</th></tr></thead><tbody>
          {visible.map(user => <tr key={user.id}><td><span className="flex items-center gap-2"><Avatar name={user.full_name}/>{user.full_name}</span></td><td>{user.email}</td><td>{roles[user.role]}</td><td><Badge value={user.active ? 'Active' : 'Inactive'}/></td><td>{user.created_at?dateLabel(user.created_at):'—'}</td><td className="directory-actions-cell">{user.id === profile.id ? 'Your account' : <DirectoryActions name={user.full_name} pending={!!archive} edit={() => { setSelected(user.id); setInvite(false) }} remove={() => setArchive(user)}/>}</td></tr>)}
        </tbody></table></div> : <Empty text="No matching users."/>}</Panel>
      </div>
    }}</QueryState>
  </>
}

function RoleOptions() {
  return <>{Object.entries(roles).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</>
}

function UserForm({ user, onSaved, onCancel }: { user?: Profile; onSaved: (id: string) => void; onCancel: () => void }) {
  const action = useAction()
  const copy = useAction()
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const role = user ? String(form.get('role')) as Role : 'staff'
    const active = form.has('active')
    void action.run(async () => {
      const id = await rpc('manage_profile', { p_id:user?.id, p_name:form.get('name'), p_email:form.get('email'), p_role:role, p_active:active, p_password:form.get('password') })
      onSaved(id)
    }, user?'Account updated.':'Staff account created.')
  }
  return <form className="form-stack p-5" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Full name"><input name="name" defaultValue={user?.full_name} maxLength={120} required/></Field>
      <Field label="Email"><input name="email" type="email" defaultValue={user?.email} maxLength={254} required/></Field>
      {user && <Field label="Role"><select name="role" defaultValue={user.role}><RoleOptions/></select></Field>}
    </div>
    <Field label={user ? 'New password (optional)' : 'Initial password'}>
      <input name="password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)}
        autoComplete="new-password" minLength={12} required={!user}/>
    </Field>
    <div className="directory-actions">
      <button type="button" className="button secondary" onClick={() => {
        const bytes = crypto.getRandomValues(new Uint8Array(18))
        setPassword('A!' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''))
      }}><Sparkles size={14}/> Generate password</button>
      <button type="button" className="button secondary" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
        {showPassword ? <EyeOff size={14}/> : <Eye size={14}/>} {showPassword ? 'Hide' : 'Show'} password
      </button>
      <button type="button" className="button secondary" disabled={!password || copy.pending}
        onClick={() => void copy.run(() => navigator.clipboard.writeText(password), 'Password copied.')}><Copy size={14}/> Copy password</button>
    </div>
    <ActionFeedback action={copy}/>
    <label className="check"><input type="checkbox" name="active" defaultChecked={user?.active ?? true}/> Active account</label>
    <ActionFeedback action={action}/>
    <div className="flex gap-2"><button className="button primary" disabled={action.pending}>{action.pending ? 'Saving…' : user ? 'Save user' : 'Create staff account'}</button><button type="button" className="button secondary" onClick={onCancel}>Cancel</button></div>
  </form>
}

export function Directory() {
  const kind = 'category'
  const config = {
    title: 'Ticket categories', table: 'ticket_categories',
    description: 'Manage the categories requesters can choose when submitting a ticket.',
  } as const
  const query = useQuery(() => records<Department>(config.table), [config.table])
  const [editing, setEditing] = useState<string>()
  const [archive, setArchive] = useState<Department>()
  const action = useAction()
  return <>
    <Title title={config.title} description={config.description} actions={<button className="button primary" onClick={() => setEditing('new')}><Plus size={17}/> Add {kind}</button>}/>
    <QueryState query={query}>{items => {
      const selected = items.find(item => item.id === editing)
      return <div className="space-y-5">
        <ActionFeedback action={action}/>
        {archive && <ArchiveDirectoryDialog id={archive.id} name={archive.name} kind={kind} close={() => setArchive(undefined)} saved={() => {
          if (editing === archive.id) setEditing(undefined)
          setArchive(undefined); query.reload()
        }}/>}
        {editing && <Panel title={(selected ? 'Edit ' : 'Add ') + kind}><form className="form-stack p-5" key={editing} onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void action.run(async () => {
            await rpc('manage_category', { p_id: selected?.id ?? null, p_name: form.get('name'), p_active: form.has('active') })
            setEditing(undefined)
            query.reload()
          }, 'Category saved.')
        }}>
          <Field label="Name"><input name="name" required maxLength={120} defaultValue={selected?.name}/></Field>
          <label className="check"><input type="checkbox" name="active" defaultChecked={selected?.active ?? true}/> Active {kind}</label>
          <div className="flex gap-2"><button className="button primary" disabled={action.pending}>{action.pending ? 'Saving…' : 'Save ' + kind}</button><button className="button secondary" type="button" onClick={() => setEditing(undefined)}>Cancel</button></div>
        </form></Panel>}
        <Panel title={config.title}>{items.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Status</th><th className="directory-actions-cell">Actions</th></tr></thead><tbody>
          {[...items].sort((a,b) => a.name.localeCompare(b.name)).map(item => <tr key={item.id}><td>{item.name}</td><td><Badge value={item.active ? 'Active' : 'Inactive'}/></td><td className="directory-actions-cell"><DirectoryActions name={item.name} pending={action.pending}
            edit={() => { setEditing(item.id); window.scrollTo(0,0) }}
            remove={() => setArchive(item)}/></td></tr>)}
        </tbody></table></div> : <Empty text="The directory is empty."/>}</Panel>
      </div>
    }}</QueryState>
  </>
}

const archiveRpc = { user: 'delete_profile', department: 'delete_department', category: 'delete_category' } as const

function ArchiveDirectoryDialog({ id, name, kind, close, saved }: {
  id: string; name: string; kind: DirectoryKind; close: () => void; saved: () => void
}) {
  const action = useAction()
  const [reason, setReason] = useState('')
  return <Modal title={'Archive ' + kind} close={close} pending={action.pending}>
    <form className="form-stack p-5" onSubmit={event => {
      event.preventDefault()
      if (action.pending || !reason.trim()) return
      void action.run(async () => {
        await rpc(archiveRpc[kind], { p_id: id, p_reason: reason.trim() })
        saved()
      }, 'Moved to Archived.')
    }}>
      <p>Move <strong>{name}</strong> to Archived?</p>
      <Field label="Archive reason"><textarea name="reason" required maxLength={1000} rows={3} value={reason} onChange={event => setReason(event.target.value)}/></Field>
      <ActionFeedback action={action}/>
      <div className="flex flex-wrap gap-2">
        <button className="button primary" disabled={action.pending || !reason.trim()}>Move to Archived</button>
        <button type="button" className="button secondary" disabled={action.pending} onClick={close}>Cancel</button>
      </div>
    </form>
  </Modal>
}

export function SystemSettings() {
  const query = useQuery(() => single<Settings>('system_settings','id',true))
  const action = useAction()
  return <><Title title="System settings" description="Manage workflow options and service deadlines."/><QueryState query={query}>{settings => <div className="max-w-3xl"><Panel title="Ticket workflow"><form className="form-stack p-5" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(() => rpc('manage_settings', { p_response: Number(form.get('response')), p_resolution: Number(form.get('resolution')), p_smart: form.has('smart') }), 'Settings saved.')
  }}>
    <div className="form-grid">
      <Field label="Response target (hours)"><input name="response" type="number" min={1} max={8760} required defaultValue={settings.response_hours}/></Field>
      <Field label="Resolution target (hours)"><input name="resolution" type="number" min={1} max={8760} required defaultValue={settings.resolution_hours}/></Field>
    </div>
    <p className="text-sm text-slate-600">New targets apply to future submissions.</p>
    <label className="check"><input type="checkbox" name="smart" defaultChecked={settings.smart_assignment}/> Suggest staff with the lowest active workload</label>
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending}>Save settings</button>
  </form></Panel></div>}</QueryState></>
}

export function AuditLog({ personal = false }: { personal?: boolean } = {}) {
  const query = useQuery(() => records<Activity>('activity_logs', undefined, 'created_at'), [], true)
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [actor, setActor] = useState('')
  const [details, setDetails] = useState('')
  const contains = (value: string, term: string) => value.toLowerCase().includes(term.trim().toLowerCase())
  return <><Title title="Activity log" description={personal ? 'Review activity on your assigned tickets.' : 'Review ticket and administrative actions.'}/><Panel>
    <QueryState query={query}>{items => {
      const actions = [...new Set(items.map(item => item.action))].sort((a, b) => a.localeCompare(b))
      const actors = [...new Set(items.map(item => item.actor_name))].sort((a, b) => a.localeCompare(b))
      const visible = items.filter(item => (!action || action === item.action) && (!actor || actor === item.actor_name) &&
        contains(item.details, details) && [item.action, item.actor_name, item.details].some(value => contains(value, search)))
      return <>
        <div className="filters">
          <Field label="Search activity"><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Action, actor, or details"/></Field>
          <Field label="Action"><select value={action} onChange={event => setAction(event.target.value)}><option value="">All actions</option>{actions.map(value => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Actor"><select value={actor} onChange={event => setActor(event.target.value)}><option value="">All actors</option>{actors.map(value => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Details"><input type="search" value={details} onChange={event => setDetails(event.target.value)} placeholder="Filter by details"/></Field>
        </div>
        <ActivityRows rows={visible}/>
      </>
    }}</QueryState>
  </Panel></>
}
