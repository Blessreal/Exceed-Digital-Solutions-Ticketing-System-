import { supabase, statuses, priorities, type Activity, type Notification, type Profile, type Role, type Ticket } from './data'

export const localDemo = !supabase && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
export const demoProfile: Profile = {
  id: 'local-demo',
  full_name: 'Avery Santos',
  email: 'admin@exceed.example',
  role: 'admin',
  department_id: null,
  active: true,
}
export const demoProfiles: Record<Role,Profile> = {
  admin: demoProfile,
  support: { ...demoProfile,id:'staff-1',full_name:'Taylor Cruz',email:'staff@exceed.example',role:'support' },
  head: { ...demoProfile,id:'demo-head',full_name:'Morgan Lim',email:'head@exceed.example',role:'head',department_id:'operations' },
  employee: { ...demoProfile,id:'requester-0',full_name:'Sam Rivera',email:'user@exceed.example',role:'employee',department_id:'operations' },
}

// Public credentials for the local dashboard preview.
export async function validDemoLogin(email: string, password: string) {
  if (email.toLowerCase() !== demoProfile.email) return false
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(password))
  const hex = Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('')
  return hex === '85b68f030f994d2cb2268f2d2ae7095962b76978f0b93a39c1772c1775eeb2a6'
}

const subjects = [
  'VPN disconnects during calls', 'Finance dashboard access request', 'Shared mailbox is unavailable',
  'Laptop battery drains quickly', 'Inventory report export fails', 'Wi-Fi drops in the training room',
  'Printer cannot connect to network', 'Reset warehouse scanner access', 'New workstation setup',
  'Recover deleted calendar invitation', 'Conference room audio cuts out', 'Enable guest network access',
]
const staff = ['Morgan Lee', 'Taylor Cruz', 'Jordan Reyes']
const requesters = ['Sam Rivera', 'Casey Garcia', 'Jamie Lim', 'Robin Tan']
const categories = ['Network and Internet', 'Account and Access', 'Hardware', 'Software']
const now = Date.now()
const stamp = (hours: number) => new Date(now + hours * 3600000).toISOString()
export const demoTickets: Ticket[] = subjects.flatMap((subject, position) => [0, 1, 2].map(round => {
  const index = position + round * subjects.length
  const status = statuses[[2, 0, 2, 1, 4, 3, 5, 0, 1, 4, 5, 4][(position + round * 2) % subjects.length]]
  const assignee = index % staff.length
  const requester = (position + round) % requesters.length
  const age = 7 + position * (4 + position % 4) + round * 56
  const category = position % categories.length
  const department = requester % 2 ? 'Finance' : 'Operations'
  return {
    id: 'example-' + index, number: 'EXC-' + new Date(now).getFullYear() + '-' + String(400 - index).padStart(5, '0'),
    subject: subject + (round ? ' · ' + ['','Main office','Field office'][round] : ''),
    description: 'The requester reported an issue affecting routine work. Review the request details and coordinate the resolution with the requester.',
    requester_id: 'requester-' + requester, requester_name: requesters[requester],
    requester_email: requesters[requester].toLowerCase().replace(' ', '.') + '@exceed.example',
    department_id: department.toLowerCase(), department_name: department, category_id: 'category-' + category, category_name: categories[category],
    priority: priorities[[3, 1, 2, 0, 1, 2, 0, 1, 1, 0, 2, 1][position]], status,
    assignee_id: status === 'Open' ? null : 'staff-' + assignee,
    assignee_name: status === 'Open' ? null : staff[assignee],
    created_at: stamp(-age), updated_at: stamp(-age + 4), response_due_at: stamp(-age + 24), resolution_due_at: stamp(-age + 72),
    responded_at: ['In Progress','Resolved','Closed','On Hold'].includes(status) ? stamp(-age + 2) : null,
    resolved_at: ['Resolved','Closed'].includes(status) ? stamp(-age + 4 + position % 3) : null,
  }
})).sort((a,b)=>b.created_at.localeCompare(a.created_at))

export const demoStaff = staff.map((full_name,index) => ({
  id: 'staff-' + index, full_name, active_count: demoTickets.filter(ticket => ticket.assignee_name === full_name && !ticket.resolved_at).length,
}))
export const demoActivity: Activity[] = demoTickets.flatMap(ticket => {
  const submitted = { id: ticket.id+'-submitted', ticket_id: ticket.id, action: 'Ticket submitted', details: ticket.number, actor_name: ticket.requester_name, created_at: ticket.created_at }
  return !ticket.assignee_name ? [submitted] : [submitted, {
    id: ticket.id+'-change', ticket_id: ticket.id, action: ticket.status === 'Resolved' ? 'Ticket resolved' : ticket.status === 'Assigned' ? 'Ticket assigned' : 'Status updated',
    details: ticket.subject, actor_name: ticket.assignee_name, created_at: ticket.updated_at,
  }]
}).sort((a,b)=>b.created_at.localeCompare(a.created_at))

export function demoData(profile:Profile) {
  const tickets = demoTickets.filter(ticket=>profile.role==='admin' ||
    (profile.role==='head'&&ticket.department_id===profile.department_id) ||
    (profile.role==='support'&&ticket.assignee_id===profile.id) ||
    (profile.role==='employee'&&ticket.requester_id===profile.id))
  const visible = new Set(tickets.map(ticket=>ticket.id))
  const activity = demoActivity.filter(row=>row.ticket_id&&visible.has(row.ticket_id))
  const notifications:Notification[] = profile.role==='employee'?activity.slice(0,4).map(row=>({
    id:row.id,ticket_id:row.ticket_id!,title:row.action,message:row.details,created_at:row.created_at,read_at:null,
  })):[]
  return {tickets,activity,notifications,staff:profile.role==='admin'?demoStaff:[]}
}
