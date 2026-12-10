export const statuses = ['Open', 'Assigned', 'In Progress', 'On Hold', 'Resolved', 'Closed']
export const priorities = ['Low', 'Medium', 'High', 'Critical']
export const roles = { admin: 'Administrator', staff: 'Support Staff', user: 'Requester' }
const demoPasswordDigest = '85b68f030f994d2cb2268f2d2ae7095962b76978f0b93a39c1772c1775eeb2a6'
export const departments = ['Operations', 'Finance', 'Technology', 'People & Culture', 'Sales']
const key = 'exceed.support.v1'
const sessionKey = 'exceed.support.session'
const now = Date.now()
const day = 86400000
const at = offset => new Date(now + offset * day).toISOString()

function seed() {
  const accounts = [
    { id: 'admin', name: 'Avery Santos', email: 'admin@exceed.example', department: 'Technology', role: 'admin', active: true },
    { id: 'staff', name: 'Taylor Cruz', email: 'staff@exceed.example', department: 'Technology', role: 'staff', active: true },
    { id: 'staff2', name: 'Jordan Reyes', email: 'jordan@exceed.example', department: 'Technology', role: 'staff', active: true },
    { id: 'user', name: 'Sam Rivera', email: 'user@exceed.example', department: 'Operations', role: 'user', active: true },
    { id: 'user2', name: 'Casey Garcia', email: 'casey@exceed.example', department: 'Finance', role: 'user', active: true },
  ]
  const categories = ['Hardware', 'Software', 'Network & Internet', 'Account & Access', 'Email', 'General Support']
  const samples = [
    ['VPN disconnects during calls', 2, 'High', 'In Progress', 'staff'],
    ['Access to the finance dashboard', 3, 'Medium', 'Open', ''],
    ['Laptop battery drains quickly', 0, 'Low', 'Assigned', 'staff2'],
    ['Shared mailbox is unavailable', 4, 'Critical', 'In Progress', 'staff'],
    ['Install the reporting add-in', 1, 'Medium', 'Resolved', 'staff'],
    ['Wi-Fi drops in the training room', 2, 'High', 'On Hold', 'staff2'],
    ['Printer cannot connect', 0, 'Medium', 'Resolved', 'staff2'],
    ['Reset warehouse scanner access', 3, 'Medium', 'Open', ''],
    ['Spreadsheet export is blank', 1, 'High', 'Assigned', 'staff'],
    ['Replace damaged monitor cable', 0, 'Low', 'Closed', 'staff2'],
    ['Update the reception display', 5, 'Low', 'Resolved', 'staff'],
    ['Recover deleted calendar invite', 4, 'Medium', 'Closed', 'staff'],
    ['Can’t sign in after password change', 3, 'High', 'In Progress', 'staff2'],
    ['Set up a new workstation', 0, 'Medium', 'Open', ''],
    ['Conference room audio drops out', 0, 'Medium', 'Resolved', 'staff'],
    ['Update inventory software', 1, 'Low', 'Closed', 'staff2'],
    ['Enable guest network access', 2, 'Low', 'Resolved', 'staff'],
    ['Mail forwarding is delayed', 4, 'Medium', 'Closed', 'staff2'],
  ]
  const tickets = samples.map(([subject, category, priority, status, assignee], index) => {
    const requester = index % 3 === 1 ? 'user2' : 'user'
    const created = at(-index * 0.39 - .1)
    return {
      id: 'sample-' + index, number: numberFor(index + 1), subject, category: categories[category], priority, status, assignee,
      requester, department: accounts.find(a => a.id === requester).department, location: index % 2 ? 'Main Office' : 'Operations Center',
      description: 'Please investigate this issue. It is affecting routine work and may require assistance from the IT support team.',
      created, updated: index < 5 ? at(-index * .03) : at(-index * .27), due: at(index < 3 ? index * .5 + .5 : -index * .28),
      resolved: ['Resolved','Closed'].includes(status) ? at(index === 4 ? -.001 : -index * .24) : null,
      files: [], messages: index === 0 ? [
        { actor: requester, body: 'The connection dropped twice during our morning call.', private: false, created },
        { actor: 'staff', body: 'I’m reviewing the connection logs. Could you share the time of the last disconnect?', private: false, created: at(-.06) },
        { actor: 'staff', body: 'Check the gateway session logs before escalating to the network team.', private: true, created: at(-.04) },
      ] : [],
      history: [{ actor: requester, text: 'Ticket submitted', created }, ...(assignee ? [{ actor: 'admin', text: 'Assigned to ' + accounts.find(a => a.id === assignee).name, created: at(-index * .35 - .05) }] : [])],
    }
  })
  return { accounts, categories, tickets, next: 19, settings: { title: 'Exceed Support Desk', sla: 72 },
    notifications: [{ id: 'seed-alert', recipient: 'staff', ticket: 'sample-0', title: 'Ticket assigned', body: tickets[0].number + ' was assigned to you.', created: at(-.1), read: false }] }
}

function numberFor(sequence) {
  return 'EXC-' + new Date().getFullYear() + '-' + String(sequence).padStart(5, '0')
}
function data() {
  const stored = localStorage.getItem(key)
  if (stored) return JSON.parse(stored)
  const initial = seed()
  localStorage.setItem(key, JSON.stringify(initial))
  return initial
}
function write(db) { localStorage.setItem(key, JSON.stringify(db)) }
const timestamp = () => new Date().toISOString()
export const done = ticket => ['Resolved', 'Closed'].includes(ticket.status)
export const late = ticket => !done(ticket) && Date.parse(ticket.due) < Date.now()
const visible = (ticket, user) => user.role === 'admin' || (user.role === 'staff' ? ticket.assignee === user.id : ticket.requester === user.id)
export async function signIn(email, password) {
  const account = data().accounts.find(a => a.active && a.email === email.trim().toLowerCase())
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(password))
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('')
  if (!account || hex !== demoPasswordDigest) throw new Error('Check your demo email and password.')
  sessionStorage.setItem(sessionKey, account.id)
}
export function signInSample(role) {
  const account = data().accounts.find(a => a.id === role && a.role === role && a.active)
  if (!account) throw new Error('This sample account is unavailable.')
  sessionStorage.setItem(sessionKey, account.id)
}
export function signOut() { sessionStorage.removeItem(sessionKey) }
export function snapshot() {
  const db = data()
  const user = db.accounts.find(a => a.active && a.id === sessionStorage.getItem(sessionKey))
  if (!user) return null
  const admin = user.role === 'admin'
  return {
    user, settings: db.settings, categories: db.categories,
    accounts: admin ? db.accounts : db.accounts.map(({ id, name, role }) => ({ id, name, role })),
    tickets: db.tickets.filter(t => visible(t, user)).map(t => user.role === 'user' ? {
      ...t, messages: t.messages.filter(m => !m.private), files: t.files.filter(f => !f.private),
      history: t.history.filter(h => !h.private),
    } : t),
    notifications: db.notifications.filter(n => n.recipient === user.id),
  }
}
export function transitions(ticket, role) {
  if (role === 'user') return []
  if (ticket.status === 'Assigned' || ticket.status === 'On Hold') return ['In Progress']
  if (ticket.status === 'In Progress') return ['On Hold', 'Resolved']
  if (ticket.status === 'Resolved' && role === 'admin') return ['Closed']
  return []
}
function alert(db, recipient, ticket, title) {
  if (recipient) db.notifications.unshift({ id: crypto.randomUUID(), recipient, ticket: ticket.id, title,
    body: ticket.number + ' · ' + ticket.subject, created: timestamp(), read: false })
}
function requireAdmin(user) { if (user.role !== 'admin') throw new Error('Administrator access required.') }

export function change(action, input = {}) {
  const db = data()
  const user = db.accounts.find(a => a.active && a.id === sessionStorage.getItem(sessionKey))
  if (!user) throw new Error('Sign in to continue.')
  if (action === 'read') {
    db.notifications.filter(n => n.recipient === user.id && (!input.id || n.id === input.id)).forEach(n => { n.read = true })
    return write(db)
  }
  if (action === 'profile') {
    if (!input.name.trim()) throw new Error('Enter your name.')
    user.name = input.name.trim()
    return write(db)
  }
  if (action === 'settings') {
    requireAdmin(user)
    if (!input.title.trim() || !Number.isInteger(+input.sla) || +input.sla < 1) throw new Error('Enter a name and a valid SLA.')
    db.settings = { title: input.title.trim(), sla: +input.sla }
    return write(db)
  }
  if (action === 'category') {
    requireAdmin(user)
    const name = input.name.trim()
    if (!name || db.categories.some(c => c.toLowerCase() === name.toLowerCase() && c !== input.previous)) throw new Error('Enter a unique category name.')
    if (input.previous) {
      db.categories = db.categories.map(c => c === input.previous ? name : c)
      db.tickets.forEach(t => { if (t.category === input.previous) t.category = name })
    } else db.categories.push(name)
    return write(db)
  }
  if (action === 'account') {
    requireAdmin(user)
    const old = db.accounts.find(a => a.id === input.id)
    if (old?.id === user.id) throw new Error('Use your profile page for your own account.')
    const email = input.email.trim().toLowerCase()
    if (!input.name.trim() || !/^\S+@\S+\.\S+$/.test(email) || !Object.hasOwn(roles, input.role) ||
      db.accounts.some(a => a.email === email && a.id !== old?.id)) throw new Error('Enter a name, unique email, and valid role.')
    if (old?.role === 'staff' && (!input.active || input.role !== 'staff') && db.tickets.some(t => t.assignee === old.id && !done(t))) {
      throw new Error('Reassign this staff member’s active tickets first.')
    }
    const account = { id: old?.id ?? crypto.randomUUID(), name: input.name.trim(), email, role: input.role, department: input.department, active: input.active }
    if (old) Object.assign(old, account)
    else db.accounts.push(account)
    return write(db)
  }
  if (action === 'create' || action === 'edit') {
    if (user.role === 'staff' || (action === 'edit' && user.role !== 'admin')) throw new Error('Ticket editing is unavailable for this role.')
    const subject = input.subject.trim()
    const description = input.description.trim()
    if (!subject || !description || !input.location.trim() || !db.categories.includes(input.category) ||
      !priorities.includes(input.priority) || !departments.includes(input.department)) throw new Error('Complete all ticket fields.')
    const created = timestamp()
    const ticket = action === 'edit' ? db.tickets.find(t => t.id === input.id) : {
      id: crypto.randomUUID(), number: numberFor(db.next++), requester: user.id, assignee: '', status: 'Open',
      created, due: new Date(Date.now() + db.settings.sla * 3600000).toISOString(), resolved: null, files: [], messages: [], history: [],
    }
    if (!ticket) throw new Error('Ticket unavailable.')
    Object.assign(ticket, { subject, description, location: input.location.trim(), priority: input.priority, category: input.category, department: input.department, updated: created })
    ticket.files.push(...(input.files ?? []))
    ticket.history.push({ actor: user.id, text: action === 'create' ? 'Ticket submitted' : 'Ticket details updated', created })
    if (action === 'create') {
      db.tickets.unshift(ticket)
      alert(db, user.id, ticket, 'Ticket submitted')
    }
    write(db)
    return ticket.id
  }
  const ticket = db.tickets.find(t => t.id === input.id && visible(t, user))
  if (!ticket) throw new Error('Ticket unavailable.')
  const created = timestamp()
  let event
  if (action === 'assign') {
    requireAdmin(user)
    const staff = db.accounts.find(a => a.id === input.staff && a.role === 'staff' && a.active)
    if (!staff || done(ticket) || ticket.assignee === staff.id) throw new Error('Select a different active staff member.')
    ticket.assignee = staff.id
    if (ticket.status === 'Open') ticket.status = 'Assigned'
    event = 'Assigned to ' + staff.name
    alert(db, staff.id, ticket, 'Ticket assigned')
    alert(db, ticket.requester, ticket, 'Support staff assigned')
  } else if (action === 'status') {
    if (!transitions(ticket, user.role).includes(input.status)) throw new Error('This status change is unavailable.')
    if (input.status === 'Resolved' && !input.resolution.trim()) throw new Error('Enter a resolution summary.')
    ticket.status = input.status
    if (input.status === 'Resolved') {
      ticket.resolved = created
      ticket.messages.push({ actor: user.id, body: input.resolution.trim(), private: false, created })
    }
    event = 'Status changed to ' + input.status
    alert(db, ticket.requester, ticket, event)
  } else if (action === 'message') {
    const body = input.body.trim()
    if ((!body && !input.files.length) || (input.private && user.role === 'user')) throw new Error('Enter a message or choose an attachment.')
    ticket.files.push(...input.files.map(file => ({ ...file, private: input.private })))
    if (body) ticket.messages.push({ actor: user.id, body, private: input.private, created })
    event = input.private ? 'Internal note added' : 'Reply posted'
    if (!input.private) alert(db, user.id === ticket.requester ? ticket.assignee : ticket.requester, ticket, 'New ticket reply')
  } else throw new Error('Unknown action.')
  ticket.updated = created
  ticket.history.push({ actor: user.id, text: event, private: action === 'message' && input.private, created })
  write(db)
}
