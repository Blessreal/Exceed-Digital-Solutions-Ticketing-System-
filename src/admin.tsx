import { useState, type FormEvent } from 'react'
import { Plus, ShieldCheck, UserCheck, UserMinus, UserPlus, UsersRound } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ActivityRows, Avatar, Breakdown, grouped, StatCards } from './dashboard'
import { client, dateLabel, records, roles, rpc, single, type Activity, type Department, type Profile, type Role, type Settings } from './data'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title, useAction, useQuery } from './ui'
import { Modal } from './workspace'

export function Users({ profile }: { profile: Profile }) {
  const [params,setParams] = useSearchParams()
  const search=params.get('search')??''
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [invite, setInvite] = useState(false)
  const [selected, setSelected] = useState<string>()
  const query = useQuery(async () => {
    const [users, departments] = await Promise.all([records<Profile>('profiles'), records<Department>('departments')])
    return { users: users.sort((a,b) => a.full_name.localeCompare(b.full_name)), departments }
  })
  return <>
    <Title title="Users" description="Invite staff, manage account access, and assign roles and departments." actions={<button className="button primary" onClick={() => { setInvite(!invite); setSelected(undefined) }}><UserPlus size={17}/> Invite user</button>}/>
    <QueryState query={query}>{({ users, departments }) => {
      const editing = users.find(user => user.id === selected)
      const visible = users.filter(user => (!role || user.role === role) && (!status || user.active === (status === 'active')) &&
        (!departmentFilter || user.department_id === departmentFilter) && [user.email,user.full_name].some(value => value.toLowerCase().includes(search.trim().toLowerCase())))
      return <div className="space-y-5">
        <StatCards items={[
          {label:'Total Users',value:users.length,note:'Directory accounts',icon:UsersRound},
          {label:'Active Users',value:users.filter(user=>user.active).length,note:'Can access the workspace',icon:UserCheck,tone:'green'},
          {label:'Inactive Users',value:users.filter(user=>!user.active).length,note:'Invited or deactivated',icon:UserMinus,tone:'amber'},
          {label:'Administrators',value:users.filter(user=>user.role==='admin').length,note:'Accounts with admin role',icon:ShieldCheck,tone:'violet'},
        ]}/>
        {invite && <Modal title="Invite user" close={()=>setInvite(false)}><UserForm departments={departments} onSaved={id => { query.reload(); setInvite(false); setSelected(id) }} onCancel={() => setInvite(false)}/></Modal>}
        {!invite && editing && <Modal title={'Edit ' + editing.full_name} close={()=>setSelected(undefined)}><UserForm key={editing.id} user={editing} departments={departments} onSaved={() => { query.reload(); setSelected(undefined) }} onCancel={() => setSelected(undefined)}/></Modal>}
        <Panel title="Role distribution"><Breakdown data={grouped(users,user=>roles[user.role])}/></Panel>
        <Panel title="User directory"><div className="filters">
          <Field label="Search users"><input value={search} onChange={event => setParams(event.target.value?{search:event.target.value}:{},{replace:true})} placeholder="Name or email"/></Field>
          <Field label="Role"><select value={role} onChange={event => setRole(event.target.value)}><option value="">All roles</option><RoleOptions/></select></Field>
          <Field label="Status"><select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
          <Field label="Department"><select value={departmentFilter} onChange={event => setDepartmentFilter(event.target.value)}><option value="">All departments</option>{departments.map(dept => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></Field>
        </div>
        {visible.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>
          {visible.map(user => <tr key={user.id}><td><span className="flex items-center gap-2"><Avatar name={user.full_name}/>{user.full_name}</span></td><td>{user.email}</td><td>{roles[user.role]}</td><td>{departments.find(item => item.id === user.department_id)?.name ?? '—'}</td><td><Badge value={user.active ? 'Active' : 'Inactive'}/></td><td>{user.created_at?dateLabel(user.created_at):'—'}</td><td>{user.id === profile.id ? 'Your account' : <button className="text-link" onClick={() => { setSelected(user.id); setInvite(false) }}>Edit</button>}</td></tr>)}
        </tbody></table></div> : <Empty text="No matching users."/>}</Panel>
      </div>
    }}</QueryState>
  </>
}

function RoleOptions() {
  return <>{Object.entries(roles).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</>
}

function UserForm({ user, departments, onSaved, onCancel }: { user?: Profile; departments: Department[]; onSaved: (id: string) => void; onCancel: () => void }) {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const role = String(form.get('role')) as Role
    const department = form.get('department') || null
    const active = form.has('active')
    if (user && (user.active!==active || user.role!==role || user.department_id!==department) &&
      !window.confirm('Apply these access changes for '+user.full_name+'?')) return
    void action.run(async () => {
      if (active && (role === 'head' || role === 'employee') && !departments.some(item => item.id === department && item.active)) {
        throw new Error('Select an active department for this role.')
      }
      let id = user?.id
      if (!id) {
        const { data, error } = await client().functions.invoke<{ id: string; auditRecorded: boolean }>('provision-user', {
          body: { fullName: form.get('name'), email: form.get('email') },
        })
        if (error) {
          const context = 'context' in error && error.context instanceof Response ? error.context : null
          const details = context ? await context.json().catch(() => null) : null
          throw new Error(details?.error ?? error.message)
        }
        if (!data?.id) throw new Error('The invitation could not be confirmed.')
        id = data.id
        if (!data.auditRecorded) throw new Error('Invitation sent, but the audit entry could not be recorded. Refresh the user directory to edit the account.');
      }
      if (user) {
        await rpc('manage_profile', { p_id: id, p_name: form.get('name'), p_role: role, p_department: department, p_active: active })
      }
      onSaved(id)
    })
  }
  return <form className="form-stack p-5" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Full name"><input name="name" defaultValue={user?.full_name} maxLength={120} required/></Field>
      <Field label="Email"><input name="email" type="email" defaultValue={user?.email} readOnly={Boolean(user)} maxLength={254} required/></Field>
      {user && <>
        <Field label="Role"><select name="role" defaultValue={user.role}><RoleOptions/></select></Field>
        <Field label="Department"><select name="department" defaultValue={user.department_id ?? ''}><option value="">None</option>{departments.filter(item => item.active || item.id === user.department_id).map(dept => <option key={dept.id} value={dept.id}>{dept.name}{dept.active ? '' : ' (inactive)'}</option>)}</select></Field>
      </>}
    </div>
    {user ? <label className="check"><input type="checkbox" name="active" defaultChecked={user.active}/> Active account</label> : <p className="text-sm text-slate-600">The invitee starts inactive. Set their role and department and activate their account after the invitation is sent.</p>}
    <ActionFeedback action={action}/>
    <div className="flex gap-2"><button className="button primary" disabled={action.pending}>{action.pending ? 'Saving…' : user ? 'Save user' : 'Send invitation'}</button><button type="button" className="button secondary" onClick={onCancel}>Cancel</button></div>
  </form>
}

export function Departments() {
  const query = useQuery(() => records<Department>('departments'))
  const [editing, setEditing] = useState<string | undefined>()
  const action = useAction()
  return <>
    <Title title="Departments" description="Maintain departments and control which ones can receive new tickets." actions={<button className="button primary" onClick={() => setEditing('new')}><Plus size={17}/> Add department</button>}/>
    <QueryState query={query}>{departments => {
      const selected = departments.find(item => item.id === editing)
      return <div className="space-y-5">
        {editing && <Panel title={selected ? 'Edit department' : 'Add department'}><form className="form-stack p-5" key={editing} onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void action.run(async () => {
            await rpc('manage_department', { p_id: selected?.id ?? null, p_name: form.get('name'), p_active: form.has('active') })
            setEditing(undefined)
            query.reload()
          })
        }}>
          <Field label="Department name"><input name="name" required maxLength={120} defaultValue={selected?.name}/></Field>
          <label className="check"><input type="checkbox" name="active" defaultChecked={selected?.active ?? true}/> Active department</label>
          <ActionFeedback action={action}/>
          <div className="flex gap-2"><button className="button primary" disabled={action.pending}>Save department</button><button className="button secondary" type="button" onClick={() => setEditing(undefined)}>Cancel</button></div>
        </form></Panel>}
        <Panel title="Department directory">{departments.length ? <div className="table-scroll"><table><thead><tr><th>Department</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {[...departments].sort((a,b) => a.name.localeCompare(b.name)).map(item => <tr key={item.id}><td>{item.name}</td><td><Badge value={item.active ? 'Active' : 'Inactive'}/></td><td><button className="text-link" onClick={() => { setEditing(item.id); window.scrollTo(0,0) }}>Edit</button></td></tr>)}
        </tbody></table></div> : <Empty text="No departments yet."/>}</Panel>
      </div>
    }}</QueryState>
  </>
}

export function SystemSettings() {
  const query = useQuery(() => single<Settings>('system_settings','id',true))
  const action = useAction()
  return <><Title title="System settings" description="Manage workflow options and service deadlines."/><QueryState query={query}>{settings => <div className="max-w-3xl"><Panel title="Ticket workflow"><form className="form-stack p-5" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(() => rpc('manage_settings', { p_reopen: form.has('reopen'), p_response: Number(form.get('response')), p_resolution: Number(form.get('resolution')), p_smart: form.has('smart') }), 'Settings saved.')
  }}>
    <div className="form-grid">
      <Field label="Response target (hours)"><input name="response" type="number" min={1} max={8760} required defaultValue={settings.response_hours}/></Field>
      <Field label="Resolution target (hours)"><input name="resolution" type="number" min={1} max={8760} required defaultValue={settings.resolution_hours}/></Field>
    </div>
    <p className="text-sm text-slate-600">New targets apply to future submissions and reopened tickets.</p>
    <label className="check"><input type="checkbox" name="reopen" defaultChecked={settings.allow_reopen}/> Allow administrators to reopen resolved or closed tickets</label>
    <label className="check"><input type="checkbox" name="smart" defaultChecked={settings.smart_assignment}/> Suggest staff with the lowest active workload</label>
    <ActionFeedback action={action}/>
    <button className="button primary self-start" disabled={action.pending}>Save settings</button>
  </form></Panel></div>}</QueryState></>
}

export function AuditLog() {
  const query = useQuery(() => records<Activity>('activity_logs', undefined, 'created_at'))
  const [search, setSearch] = useState('')
  return <><Title title="Activity log" description="Review ticket and administrative actions."/><Panel>
    <div className="filters"><Field label="Search activity"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Action, actor, or details"/></Field></div>
    <QueryState query={query}>{items => <ActivityRows rows={items.filter(item => [item.action,item.actor_name,item.details].some(value => value.toLowerCase().includes(search.trim().toLowerCase())))}/>}</QueryState>
  </Panel></>
}
