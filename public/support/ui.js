import { done, late, priorities, roles, statuses } from './store.js'

const paths = {
  logo: '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="m10 12 2 2 3-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  ticket: '<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z"/><path d="M13 6v2m0 3v2m0 3v2"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8 12h8m-8 4h6"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v2"/>',
  tag: '<path d="M3 4h8l10 10-7 7L3 10z"/><circle cx="7.5" cy="8.5" r="1"/>',
  chart: '<path d="M4 3v17h17M8 16v-4m5 4V8m5 8V5"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  settings: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M7 17 17 7M7 7h10v10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  alert: '<path d="m12 3 10 17H2zM12 9v4m0 3h.01"/>',
  activity: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m12-8h6v16h-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
}
export const icon = (name, size = 19) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? ''}</svg>`
export const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const initials = name => String(name).split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0]).join('').toUpperCase()
export const date = value => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
export const day = value => {
  const d = new Date(value)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}
export const badge = value => `<span class="badge ${h(value.toLowerCase().replaceAll(' ','-'))}"><i></i>${h(value)}</span>`
export const avatar = name => `<span class="avatar">${h(initials(name))}</span>`
export const person = (db, id) => db.accounts.find(a=>a.id===id)?.name ?? 'Unassigned'
export const brand = title => `<span class="brand-mark">${icon('logo',23)}</span><span class="brand-name">${h(title)}<small>IT SERVICE DESK</small></span>`
export const empty = text => `<div class="empty">${icon('ticket',25)}<p>${h(text)}</p></div>`
export const select = (entries, chosen = '') => entries.map(item => {
  const [id,label] = Array.isArray(item) ? item : [item,item]
  return `<option value="${h(id)}"${id===chosen?' selected':''}>${h(label)}</option>`
}).join('')
export const field = (label, control) => `<label class="field"><span>${h(label)}</span>${control}</label>`
export const panel = (title, body, action = '', cls = '') => `<section class="panel ${cls}"><header class="panel-head"><h2>${h(title)}</h2>${action}</header>${body}</section>`
export const pageTitle = (title, description, actions = '') => `<div class="page-heading"><div><h1 tabindex="-1">${h(title)}</h1><p>${h(description)}</p></div>${actions}</div>`
export const button = (text, href, ico = '', cls = 'secondary') => `<a class="button ${cls}" href="${h(href)}">${ico?icon(ico,17):''}${h(text)}</a>`
export const createButton = () => button('Create Ticket','#/new','plus','primary')
const viewAll = href => button('View all',href,'chevron','secondary compact')

export function ticketTable(db, tickets, { compact = false, sort = '', direction = '' } = {}) {
  const keys = compact ? [['subject','Ticket'],['priority','Priority'],['status','Status'],['assignee','Assigned To']] :
    [['number','Ticket ID'],['subject','Subject'],['requester','Requester'],['department','Department'],['category','Category'],['priority','Priority'],['status','Status'],['assignee','Assigned staff'],['created','Date created']]
  return tickets.length ? `<div class="table-wrap"><table><thead><tr>${keys.map(([key,label]) =>
    `<th ${sort===key?`aria-sort="${direction==='asc'?'ascending':'descending'}"`:''}>${compact?h(label):`<button class="sort" data-sort="${key}">${h(label)} <span>${sort===key?(direction==='asc'?'↑':'↓'):'↕'}</span></button>`}</th>`).join('')}<th>Actions</th></tr></thead>
  <tbody>${tickets.map(ticket=>`<tr>${keys.map(([key])=>`<td>${ticketCell(db,ticket,key,compact)}</td>`).join('')}
  <td><a class="icon-button" href="#/ticket/${h(ticket.id)}" aria-label="View ${h(ticket.number)}">${icon('arrow',16)}</a></td></tr>`).join('')}</tbody></table></div>` : empty('No tickets to show.')
}

function ticketCell(db, ticket, key, compact) {
  if (key === 'subject') return `<a class="subject" href="#/ticket/${h(ticket.id)}">${h(ticket.subject)}</a>${compact?`<small>${h(ticket.number)} · ${h(ticket.category)}</small>`:''}`
  if (key === 'status' || key === 'priority') return badge(ticket[key])
  if (key === 'created') return date(ticket.created)
  if (key === 'assignee' || key === 'requester') {
    const name = person(db, ticket[key])
    return `<span class="person">${ticket[key] ? avatar(name) : ''}${h(name)}</span>`
  }
  return h(ticket[key])
}

export function events(db, tickets) {
  return tickets.flatMap(ticket => ticket.history.map(item => ({ ...item, ticket }))).sort((a,b)=>b.created.localeCompare(a.created))
}
export function eventList(db, list) {
  return list.length ? `<ol class="event-list">${list.map(item=>`<li><span class="event-icon">${icon('activity',16)}</span><div><a href="#/ticket/${h(item.ticket.id)}">${h(item.text)}</a><small>${h(person(db,item.actor))} · ${h(item.ticket.number)}</small></div><time>${date(item.created)}</time></li>`).join('')}</ol>` : empty('No recent updates.')
}
export function ticketList(tickets, subtitle) {
  return tickets.length ? `<ul class="ticket-list">${tickets.map(t=>`<li><a href="#/ticket/${h(t.id)}"><span class="event-icon">${icon('ticket',16)}</span><div><strong>${h(t.subject)}</strong><small>${h(subtitle(t))}</small></div>${badge(t.priority)}</a></li>`).join('')}</ul>` : empty('No tickets to show.')
}

function metric(label,value,ico,tone) {
  return `<article class="metric"><span class="metric-icon ${tone}">${icon(ico,20)}</span><span>${h(label)}</span><strong>${value}</strong></article>`
}
function activityChart(tickets) {
  const count = Array.from({length:7},(_,i)=>{
    const target = new Date()
    target.setDate(target.getDate()+i-6)
    return { name: target.toLocaleDateString('en',{weekday:'short'}), created: tickets.filter(t=>day(t.created)===day(target)).length,
      resolved: tickets.filter(t=>t.resolved && day(t.resolved)===day(target)).length }
  })
  const max = Math.ceil(Math.max(3,...count.flatMap(c=>[c.created,c.resolved]))/3)*3
  return `<p class="chart-note">Tickets created and resolved in the last 7 days</p>
    <div class="bar-chart" role="img" aria-label="${h(count.map(d=>d.name+': '+d.created+' created, '+d.resolved+' resolved').join('; '))}">
      <div class="axis-labels"><span>${max}</span><span>${Math.round(max*2/3)}</span><span>${Math.round(max/3)}</span><span>0</span></div>
      <div class="bar-series">${count.map(item=>`<div class="bar-day"><div class="bar-pair"><span class="series-created" style="height:${item.created/max*100}%" title="${item.created} created"></span><span class="series-resolved" style="height:${item.resolved/max*100}%" title="${item.resolved} resolved"></span></div><small>${item.name}</small></div>`).join('')}</div>
    </div><div class="legend"><span><i class="series-created"></i>Created</span><span><i class="series-resolved"></i>Resolved</span></div>`
}
const chartColors = ['#d6ff38','#b9deff','#83baf1','#f3bd65','#78c985','#a6adae']
function statusChart(tickets) {
  let start = 0
  const items = statuses.map((name,i)=>{
    const count=tickets.filter(t=>t.status===name).length
    const from=start
    start+=count / (tickets.length||1) * 100
    return {name,count,from,to:start,color:chartColors[i]}
  })
  const segments = items.filter(item=>item.count).map(item=>`${item.color} ${item.from}% ${item.to}%`).join(',')
  return `<div class="status-chart"><div class="donut" style="background:${segments?'conic-gradient('+segments+')':'#e9ecec'}"><span><strong>${tickets.length}</strong><small>Total tickets</small></span></div><ul>${items.map(item=>`<li><i style="background:${item.color}"></i><span>${item.name}</span><strong>${item.count}</strong></li>`).join('')}</ul></div>`
}
function breakdown(rows) {
  const max=Math.max(1,...rows.map(row=>row.count))
  return rows.length ? `<ul class="breakdown">${rows.map(row=>`<li><span>${h(row.label)}</span><strong>${row.count}</strong><progress value="${row.count}" max="${max}" aria-label="${h(row.label)}"></progress></li>`).join('')}</ul>` : empty('No data to show.')
}
export function dashboard(db) {
  const tickets = [...db.tickets].sort((a,b)=>b.created.localeCompare(a.created))
  const owned = tickets.filter(t=>t.requester===db.user.id)
  const count = status => tickets.filter(t=>t.status===status).length
  const alerts = tickets.filter(late)
  const first = db.user.name.split(' ')[0]
  const isAdmin = db.user.role==='admin'
  const isStaff = db.user.role==='staff'
  const title = isAdmin ? 'Dashboard' : isStaff ? 'Support Dashboard' : 'My Support Portal'
  const header = pageTitle(title,isAdmin?'Manage and monitor your IT support operations.':isStaff?'Review assignments and prioritize your support queue.':'Submit requests and stay up to date with IT support.',isStaff?'':createButton())
  const hero = `<section class="hero"><div><p>${isAdmin?'IT SUPPORT OVERVIEW':isStaff?'MY SUPPORT QUEUE':'IT SUPPORT PORTAL'}</p><h2>Welcome back, ${h(first)}.</h2><div>${isAdmin?'Here’s what’s happening across your support desk today.':isStaff?'Track upcoming deadlines and stay on top of your assigned tickets.':'Get help with technical issues and follow your requests in one place.'}</div>${button(isAdmin?'View all tickets':isStaff?'View assignments':'View my tickets',isAdmin?'#/tickets':isStaff?'#/assigned':'#/mine','arrow','hero-button')}</div><div class="hero-art" aria-hidden="true"><span>${icon(isStaff?'clipboard':'logo',51)}</span></div></section>`
  if (isAdmin) {
    const metrics = [['Total Tickets',tickets.length,'ticket','blue'],['Open Tickets',count('Open'),'clipboard','lime'],['In Progress',count('In Progress'),'activity','purple'],['Resolved Tickets',tickets.filter(t=>t.resolved).length,'check','green'],['Overdue Tickets',alerts.length,'clock','orange']]
    const workload = db.accounts.filter(a=>a.role==='staff'&&a.active).map(a=>({label:a.name,count:tickets.filter(t=>t.assignee===a.id&&!done(t)).length}))
    return header+hero+`<div class="metrics">${metrics.map(args=>metric(...args)).join('')}</div>
      <div class="dashboard-grid">${panel('Ticket activity',activityChart(tickets),`<span class="period">Last 7 days</span>`)}${panel('Ticket status',statusChart(tickets))}</div>
      <div class="dashboard-grid">${panel('Recent tickets',ticketTable(db,tickets.slice(0,5),{compact:true}),viewAll('#/tickets'))}
      ${panel('Recent system activity',eventList(db,events(db,tickets).slice(0,5)))}</div>
      <div class="dashboard-grid equal">${panel('Ticket priorities',breakdown(priorities.map(label=>({label,count:tickets.filter(t=>t.priority===label).length}))))}
      ${panel('Staff workload',breakdown(workload),viewAll('#/staff'))}
      ${panel('Pending assignments',ticketList(tickets.filter(t=>!t.assignee&&!done(t)).slice(0,4),t=>t.number),viewAll('#/tickets?queue=unassigned'))}
      ${panel('Overdue alerts',ticketList(alerts.slice(0,4),t=>'Due '+date(t.due)))}</div>`
  }
  if (isStaff) {
    const metrics = [['Assigned Tickets',tickets.length,'ticket','blue'],['Pending Tickets',count('Assigned')+count('On Hold'),'clock','orange'],['In Progress',count('In Progress'),'activity','purple'],['Resolved Today',tickets.filter(t=>t.resolved&&day(t.resolved)===day(new Date())).length,'check','green']]
    const messages=tickets.flatMap(t=>t.messages.filter(m=>m.actor===t.requester&&!m.private).map(m=>({ ...m,ticket:t,text:m.body }))).sort((a,b)=>b.created.localeCompare(a.created))
    return header+hero+`<div class="metrics four">${metrics.map(args=>metric(...args)).join('')}</div><div class="dashboard-grid">
      ${panel('My assigned tickets',ticketTable(db,tickets.slice(0,6),{compact:true}),viewAll('#/assigned'))}
      ${panel('High priority issues',ticketList(tickets.filter(t=>!done(t)&&['High','Critical'].includes(t.priority)).slice(0,5),t=>t.number))}
      ${panel('Recent ticket updates',eventList(db,events(db,tickets).slice(0,5)))}
      ${panel('Upcoming deadlines',ticketList(tickets.filter(t=>!done(t)&&!late(t)).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,5),t=>'Due '+date(t.due)))}
      ${panel('Recent user messages',eventList(db,messages.slice(0,5)))}</div>`
  }
  const metrics = [['Total Submitted',owned.length,'ticket','blue'],['Pending Requests',owned.filter(t=>['Open','Assigned','On Hold'].includes(t.status)).length,'clock','orange'],['In Progress',count('In Progress'),'activity','purple'],['Resolved Requests',owned.filter(t=>t.resolved).length,'check','green']]
  const faq = [['What should I include in a ticket?','Describe what happened, when it started, and anything you already tried. Include screenshots if they help.'],['Where can I track my request?','Open My Tickets and select your ticket to see its status, replies, and activity.'],['How do I reply to support?','Open the ticket and use the reply form in the conversation section.']]
  return header+hero+`<div class="metrics four">${metrics.map(args=>metric(...args)).join('')}</div>
    <div class="dashboard-grid">${panel('Recent ticket activity',eventList(db,events(db,owned).slice(0,6)),viewAll('#/mine'))}
    ${panel('Frequently asked questions',`<div class="faq">${faq.map(([q,a])=>`<details><summary>${h(q)}</summary><p>${h(a)}</p></details>`).join('')}</div>`)}</div>`
}
export const roleName = role => roles[role] ?? ''
