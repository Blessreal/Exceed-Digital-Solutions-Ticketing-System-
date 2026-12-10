import { departments, done, late, priorities, roles, statuses, transitions } from './store.js'
import { avatar, badge, button, createButton, date, day, empty, eventList, field, h, icon, pageTitle, panel, person, roleName, select, ticketTable } from './ui.js'

const input = (name,value='',attrs='') => `<input name="${name}" value="${h(value)}" ${attrs}>`
const options = (name,values,selected='') => `<select name="${name}">${select(values,selected)}</select>`
const save = text => `<button class="button primary" type="submit">${h(text)}</button>`
const hidden = (name,value) => input(name,value,'type="hidden"')
const errors = '<p class="form-error" role="alert" hidden></p>'
const fileInput = field('Attachments', '<input name="files" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" multiple><small>PDF, JPEG, PNG or text · 350 KB combined</small>')

export function scopeTickets(db,path,params) {
  return db.tickets.filter(t=>(path!=='assigned'||(db.user.role==='staff'?t.assignee===db.user.id:t.assignee)) &&
    (path!=='mine'||t.requester===db.user.id) && (params.get('queue')!=='unassigned'||(!t.assignee&&!done(t))))
}

export function matchingTickets(tickets, filters) {
  const needle = (filters.search ?? '').trim().toLowerCase()
  return tickets.filter(t=>(!needle||[t.subject,t.number,t.category].some(x=>x.toLowerCase().includes(needle))) &&
    (!filters.status||t.status===filters.status) && (!filters.priority||t.priority===filters.priority) &&
    (!filters.category||t.category===filters.category) && (!filters.from||day(t.created)>=filters.from) &&
    (!filters.to||day(t.created)<=filters.to))
}

export function ticketResults(db, tickets, state) {
  const ordered = matchingTickets(tickets,state.filters).sort((a,b)=>{
    const sortValue = ticket => state.sort==='requester'||state.sort==='assignee' ? person(db,ticket[state.sort]) :
      state.sort==='priority' ? priorities.indexOf(ticket.priority) : ticket[state.sort]
    const left=sortValue(a),right=sortValue(b)
    const comparison=typeof left==='number'?left-right:String(left).localeCompare(String(right),'en',{numeric:true})
    return state.direction==='asc'?comparison:-comparison
  })
  const maxPage=Math.max(1,Math.ceil(ordered.length/8))
  state.page=Math.min(state.page,maxPage)
  return ticketTable(db,ordered.slice((state.page-1)*8,state.page*8),state) +
    `<div class="pagination"><span>${ordered.length} tickets · Page ${state.page} of ${maxPage}</span><div><button class="button secondary compact" data-page="${state.page-1}" ${state.page===1?'disabled':''}>Previous</button><button class="button secondary compact" data-page="${state.page+1}" ${state.page===maxPage?'disabled':''}>Next</button></div></div>`
}

export function ticketsPage(db,path,tickets,state) {
  const title = {tickets:'All Tickets',assigned:'Assigned Tickets',mine:'My Tickets'}[path]
  const { filters }=state
  return pageTitle(title,'Search, filter, and track support tickets.',db.user.role==='staff'?'':createButton())+
    panel('Ticket directory',`<form class="filters" data-filter>
      ${field('Search tickets',input('search',filters.search,'type="search" placeholder="Ticket ID or subject"'))}
      ${field('Status',options('status',[['','All statuses'],...statuses],filters.status))}
      ${field('Priority',options('priority',[['','All priorities'],...priorities],filters.priority))}
      ${field('Category',options('category',[['','All categories'],...db.categories],filters.category))}
      ${field('From',input('from',filters.from,'type="date"'))}
      ${field('Through',input('to',filters.to,'type="date"'))}
      <button class="button secondary" type="reset">Clear filters</button>
    </form><div id="ticket-results">${ticketResults(db,tickets,state)}</div>`)
}

export function ticketForm(db,ticket) {
  return button(ticket?'Back to ticket':'Back to dashboard',ticket?'#/ticket/'+ticket.id:'#/','chevron','secondary compact')+
    pageTitle(ticket?'Edit ticket':'Create a ticket',ticket?'Update request details.':'Give the support team the information they need to help.')+
    panel('Request details',`<form class="form" data-action="${ticket?'edit':'create'}">${hidden('id',ticket?.id)}
      ${field('Ticket subject',input('subject',ticket?.subject,'required maxlength="160" placeholder="Briefly describe the issue"'))}
      <div class="form-grid">
        ${field('Category',`<select name="category" required>${select([['','Select a category'],...db.categories],ticket?.category)}</select>`)}
        ${field('Priority',options('priority',priorities,ticket?.priority??'Medium'))}
        ${field('Department',options('department',departments,ticket?.department??db.user.department))}
        ${field('Location',input('location',ticket?.location,'required maxlength="120" placeholder="Office, floor, or site"'))}
      </div>
      ${field('Description',`<textarea name="description" required maxlength="5000" rows="6" placeholder="What happened and what have you tried?">${h(ticket?.description)}</textarea>`)}
      ${fileInput}${errors}<div class="form-actions">${save(ticket?'Save changes':'Submit ticket')}${button('Cancel',ticket?'#/ticket/'+ticket.id:'#/')}</div>
    </form>`,'','form-panel')
}

function messages(db,items) {
  return items.length?`<ul class="messages">${items.map(m=>`<li>${avatar(person(db,m.actor))}<div><strong>${h(person(db,m.actor))}</strong><small>${date(m.created)}</small><p>${h(m.body)}</p></div></li>`).join('')}</ul>`:empty('No messages yet.')
}
function replyForm(ticket,privateNote) {
  return `<form class="form reply" data-action="message">${hidden('id',ticket.id)}${privateNote?hidden('private','1'):''}
    ${field(privateNote?'Write an internal note':'Write a reply','<textarea name="body" maxlength="5000" rows="3" placeholder="Write your message…"></textarea>')}
    ${fileInput}${errors}${save(privateNote?'Add private note':'Send reply')}</form>`
}
export function ticketDetail(db,ticket) {
  const admin=db.user.role==='admin'
  const staff=db.user.role!=='user'
  const next=transitions(ticket,db.user.role)
  const list=db.accounts.filter(a=>a.role==='staff'&&a.active&&a.id!==ticket.assignee)
  const downloads = ticket.files.length ? `<ul class="file-list">${ticket.files.map((f,i)=>`<li><button class="button secondary compact" data-download="${i}" data-ticket="${h(ticket.id)}">${icon('upload',15)}${h(f.name)}</button>${f.private?'<span class="hint">Private</span>':''}</li>`).join('')}</ul>` : empty('No attachments.')
  const info = [['Requester',person(db,ticket.requester)],['Assigned staff',person(db,ticket.assignee)],['Department',ticket.department],['Category',ticket.category],['Location',ticket.location],['Created',date(ticket.created)],['Deadline',date(ticket.due)+(late(ticket)?' · Overdue':'')]]
  return pageTitle(ticket.subject,ticket.number,`<div class="heading-actions">${badge(ticket.status)}${badge(ticket.priority)}${admin?button('Edit ticket','#/edit/'+ticket.id):''}</div>`)+
    `<div class="detail-grid"><div class="stack">
    ${panel('Description',`<p class="description">${h(ticket.description)}</p>`)}
    ${panel('Attachments',downloads)}
    ${panel('Conversation',messages(db,ticket.messages.filter(m=>!m.private))+replyForm(ticket,false))}
    ${staff?panel('Private internal notes',`<p class="panel-note">Visible to administrators and assigned support staff.</p>`+messages(db,ticket.messages.filter(m=>m.private))+replyForm(ticket,true)):''}
    </div><aside class="stack">
    ${panel('Ticket information',`<dl class="metadata">${info.map(([label,value])=>`<dt>${h(label)}</dt><dd>${h(value)}</dd>`).join('')}</dl>`)}
    ${admin&&!done(ticket)?panel('Assign staff',`<form class="form" data-action="assign">${hidden('id',ticket.id)}
      ${field('Support staff',options('staff',list.map(a=>[a.id,a.name+' · '+db.tickets.filter(t=>t.assignee===a.id&&!done(t)).length+' active'])))}
      ${errors}<button class="button primary" ${list.length?'':'disabled'}>Save assignment</button></form>`):''}
    ${next.length?panel('Update status',`<form class="form" data-action="status">${hidden('id',ticket.id)}
      ${field('Next status',`<select name="status" data-status>${select(next.map(s=>[s,ticket.status==='Assigned'?'Accept ticket · In Progress':s]))}</select>`)}
      <div data-resolution hidden>${field('Resolution summary','<textarea name="resolution" rows="3" maxlength="5000"></textarea>')}</div>
      ${errors}${save(ticket.status==='Assigned'?'Accept ticket':'Update status')}</form>`):''}
    ${panel('Activity timeline',eventList(db,[...ticket.history].reverse().map(item=>({...item,ticket}))))}
    </aside></div>`
}

export function accountsPage(db,onlyStaff,editId) {
  const current=db.accounts.find(a=>a.id===editId)
  const editing=editId==='new'||current
  const visible=db.accounts.filter(a=>!onlyStaff||a.role==='staff')
  const base=onlyStaff?'staff':'users'
  const title=onlyStaff?'Staff Management':'User Management'
  const editor=editing?panel(current?'Edit account':'Add account',`<form class="form" data-action="account">${hidden('id',current?.id)}
    <div class="form-grid">${field('Full name',input('name',current?.name,'required maxlength="120"'))}
    ${field('Work email',input('email',current?.email,'type="email" required maxlength="254"'))}
    ${field('Role',options('role',Object.entries(roles),current?.role??(onlyStaff?'staff':'user')))}
    ${field('Department',options('department',departments,current?.department))}</div>
    <label class="check"><input type="checkbox" name="active" ${current?.active===false?'':'checked'}> Active account</label>
    ${errors}<div class="form-actions">${save('Save account')}${button('Cancel','#/'+base)}</div></form>`,'','form-panel'):''
  return pageTitle(title,'Manage directory profiles, roles, and account status.',button(onlyStaff?'Add staff':'Add user','#/'+base+'/new','plus','primary'))+
    `<div class="stack">${editor}${panel('Directory',visible.length?`<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead><tbody>
    ${visible.map(a=>`<tr><td><span class="person">${avatar(a.name)}${h(a.name)}</span></td><td>${h(a.email)}</td><td>${h(roleName(a.role))}</td><td>${h(a.department)}</td><td>${badge(a.active?'Active':'Inactive')}</td><td>${a.id===db.user.id?'Your account':button('Edit','#/'+base+'/'+a.id,'','secondary compact')}</td></tr>`).join('')}</tbody></table></div>`:empty('No accounts.'))}</div>`
}
export function categoriesPage(db,category) {
  return pageTitle('Categories','Organize the subjects requesters can choose when opening a ticket.')+
    `<div class="detail-grid">${panel('Ticket categories',`<ul class="directory-list">${db.categories.map(c=>`<li><span>${h(c)} <small>${db.tickets.filter(t=>t.category===c).length} tickets</small></span>${button('Edit','#/categories/'+encodeURIComponent(c),'','secondary compact')}</li>`).join('')}</ul>`)}
    ${panel(category?'Edit category':'Add category',`<form class="form" data-action="category">${hidden('previous',category)}${field('Category name',input('name',category,'required maxlength="80"'))}${errors}
    <div class="form-actions">${save('Save category')}${category?button('Cancel','#/categories'):''}</div></form>`)}</div>`
}
export function settingsPage(db,profile=false) {
  return profile?pageTitle('Profile settings','Update how your name appears to other users.')+
    panel('Your profile',`<form class="form" data-action="profile">${field('Full name',input('name',db.user.name,'required maxlength="120"'))}
      ${field('Work email',input('email',db.user.email,'readonly'))}${field('Role',input('role',roleName(db.user.role),'readonly'))}${errors}${save('Save profile')}</form>`,'','form-panel'):
    pageTitle('System settings','Customize the workspace and its default service deadline.')+
    panel('Workspace settings',`<form class="form" data-action="settings">${field('Workspace name',input('title',db.settings.title,'required maxlength="45"'))}
      ${field('Default resolution target (hours)',input('sla',db.settings.sla,'type="number" min="1" max="8760" required'))}${errors}${save('Save settings')}</form>`,'','form-panel')
}

export function notificationItems(db,compact=false) {
  const list=compact?db.notifications.slice(0,5):db.notifications
  return list.length?`<ul class="directory-list">${list.map(n=>`<li><div><a class="subject" href="#/ticket/${h(n.ticket)}">${h(n.title)}</a><small>${h(n.body)} · ${date(n.created)}</small></div>
    ${n.read?'':`<button class="button secondary compact" data-read="${h(n.id)}">Mark read</button>`}</li>`).join('')}</ul>`:empty('You’re all caught up.')
}
export function notificationsPage(db) {
  return pageTitle('Notifications','Stay informed about changes to your tickets.')+
    panel('Inbox',notificationItems(db),`<button class="button secondary compact" data-read="all" ${db.notifications.some(n=>!n.read)?'':'disabled'}>Mark all as read</button>`)
}
export function reportRows(db,kind,status) {
  const tickets=db.tickets.filter(t=>!status||t.status===status)
  const getter={status:t=>t.status,priority:t=>t.priority,category:t=>t.category,staff:t=>person(db,t.assignee),month:t=>day(t.created).slice(0,7)}[kind]
  const counts=new Map()
  for(const t of tickets) {
    const group=getter(t)
    const row=counts.get(group)??[group,0,0,0]
    row[1]++
    if(t.resolved) row[2]++
    if(late(t)) row[3]++
    counts.set(group,row)
  }
  return [...counts.values()].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]))
}
export function reportsPage(db,report) {
  const rows=reportRows(db,report.kind,report.status)
  return pageTitle('Reports & Analytics','Compare ticket volume, resolutions, and overdue workload.',`<div class="heading-actions"><button class="button secondary" data-print>Print</button><button class="button primary" data-export>Export CSV</button></div>`)+
    panel('Ticket report',`<form class="filters" data-report>${field('Group by',options('kind',[['status','Status'],['category','Category'],['priority','Priority'],['staff','Assigned staff'],['month','Month']],report.kind))}
      ${field('Status',options('status',[['','All statuses'],...statuses],report.status))}</form>`+(rows.length?
      `<div class="table-wrap"><table><thead><tr><th>Group</th><th>Total tickets</th><th>Resolved</th><th>Overdue</th></tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${h(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:empty('No records match these filters.')))
}
