import { change, signIn, signInSample, signOut, snapshot } from './store.js'
import { accountsPage, categoriesPage, matchingTickets, notificationItems, notificationsPage, reportRows, reportsPage, scopeTickets, settingsPage, ticketDetail, ticketForm, ticketResults, ticketsPage } from './pages.js'
import { avatar, brand, button, dashboard, h, icon, pageTitle, person, roleName } from './ui.js'

const app = document.querySelector('#app')
const toast = document.querySelector('#toast')
let toastTimer
let menuOpen = false
let navCompact = localStorage.getItem('exceed.support.compact')==='yes'
let popup = ''
let globalQuery = ''
let lastRoute = ''
const table = { filters:{},sort:'created',direction:'desc',page:1 }
const report = { kind:'status',status:'' }
const labels = {
  '': ['Dashboard','grid'], tickets:['All Tickets','ticket'], assigned:['Assigned Tickets','clipboard'], mine:['My Tickets','ticket'],
  staff:['Staff Management','users'], users:['User Management','user'], categories:['Categories','tag'],
  reports:['Reports & Analytics','chart'], notifications:['Notifications','bell'], settings:['Settings','settings'], profile:['Profile Settings','user'],
  ticket:['Ticket Details','ticket'], new:['Create Ticket','plus'], edit:['Edit Ticket','ticket'],
}
const routesByRole = {
  admin: ['','tickets','assigned','mine','staff','users','categories','reports','notifications','settings','profile','ticket','new','edit'],
  staff: ['','assigned','notifications','profile','ticket'],
  user: ['','mine','notifications','profile','ticket','new'],
}
function route() {
  const [path='', query=''] = location.hash.replace(/^#\/?/,'').split('?')
  const [page='', ...rest] = path.split('/')
  let id = rest.join('/')
  try { id=decodeURIComponent(id) } catch { id='' }
  return { page, id, params:new URLSearchParams(query) }
}
function notify(message) {
  toast.textContent=message
  toast.classList.add('visible')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>toast.classList.remove('visible'),3600)
}

function loginView() {
  return `<main class="login-layout" id="content"><section class="login-story">
    <div class="brand">${brand('Exceed Support Desk')}</div>
    <div><span class="period">IT SERVICE DESK</span><h1>Support that keeps work moving.</h1>
    <p>Submit requests, manage assignments, and follow every ticket through resolution.</p></div>
    <div class="login-art" aria-hidden="true">${icon('logo',100)}</div>
  </section><section class="login-form"><div>
    <h2>Welcome back</h2><p>Sign in to your Exceed workspace.</p>
    <form class="form" data-action="login">
      <label class="field"><span>Work email</span><input type="email" name="email" autocomplete="username" required></label>
      <label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>
      <p class="form-error" role="alert" hidden></p><button class="button primary" type="submit">Sign in ${icon('arrow',16)}</button>
    </form>
    <div class="demo-options"><strong>Local demo accounts</strong><p>Choose a role to sign in with sample data.</p><div>
    ${[['admin','Admin'],['staff','Staff'],['user','Requester']].map(([role,label])=>`<button class="button secondary compact" data-demo="${role}">${label}</button>`).join('')}
    </div></div>
  </div></section></main>`
}

function navigation(db,page) {
  const groups = [
    ['WORKSPACE',['','tickets','assigned','mine']],
    ['MANAGEMENT',['staff','users','categories']],
    ['INSIGHTS',['reports','notifications','settings']],
  ]
  return groups.map(([label,keys])=>{
    const allowed=keys.filter(key=>routesByRole[db.user.role].includes(key))
    if(!allowed.length) return ''
    return `<div class="nav-group"><p>${label}</p>${allowed.map(key=>{
      const [text,ico]=labels[key]
      return `<a href="#/${key}" class="nav-link ${page===key?'active':''}" ${page===key?'aria-current="page"':''} title="${text}">${icon(ico)}<span>${text}</span>${page===key?icon('chevron',14):''}</a>`
    }).join('')}</div>`
  }).join('')
}

function globalResults(db) {
  if (!globalQuery.trim()) return ''
  const matches=matchingTickets(db.tickets,{search:globalQuery}).slice(0,6)
  return `<div class="dropdown search-results" id="global-results"><ul>${matches.map(t=>`<li><a href="#/ticket/${h(t.id)}"><strong>${h(t.subject)}</strong><small>${h(t.number)} · ${h(person(db,t.requester))}</small></a></li>`).join('') || '<li class="hint">No matching tickets</li>'}</ul></div>`
}
function content(db,r) {
  const {page,id,params}=r
  if(!routesByRole[db.user.role].includes(page)) return pageTitle('Page unavailable','This page is outside your workspace access.')+button('Back to dashboard','#/')
  if(!page) return dashboard(db)
  if(['tickets','assigned','mine'].includes(page)) return ticketsPage(db,page,scopeTickets(db,page,params),table)
  if(page==='new') return ticketForm(db)
  if(page==='ticket'||page==='edit') {
    const ticket=db.tickets.find(t=>t.id===id)
    return ticket ? page==='edit'?ticketForm(db,ticket):ticketDetail(db,ticket) : pageTitle('Ticket unavailable','Return to your dashboard to find an accessible ticket.')+button('Back to dashboard','#/')
  }
  if(page==='staff'||page==='users') return accountsPage(db,page==='staff',id)
  if(page==='categories') return categoriesPage(db,id)
  if(page==='reports') return reportsPage(db,report)
  if(page==='notifications') return notificationsPage(db)
  return settingsPage(db,page==='profile')
}
function shell(db,r) {
  const unread=db.notifications.filter(n=>!n.read).length
  const page = labels[r.page]?.[0] ?? 'Page unavailable'
  const dashboardLabel = db.user.role==='staff'?'Support Dashboard':db.user.role==='user'?'My Support Portal':'Dashboard'
  return `<div class="shell ${navCompact?'nav-compact':''} ${menuOpen?'menu-open':''}">
    <button class="scrim" data-close aria-label="Close navigation"></button>
    <aside class="sidebar"><a class="brand" href="#/">${brand(db.settings.title)}</a>
      <nav aria-label="Main navigation">${navigation(db,r.page)}</nav>
      <div class="sidebar-bottom">
        <div class="local-label"><i></i> Local demo</div>
        <a class="sidebar-profile" href="#/profile" title="Profile settings">${avatar(db.user.name)}<span><strong>${h(db.user.name)}</strong><small>${h(roleName(db.user.role))}</small></span></a>
        <button class="nav-link signout" data-logout title="Sign out">${icon('logout')}<span>Sign out</span></button>
      </div>
    </aside>
    <div class="workspace"><header class="topbar">
      <button class="icon-button menu-toggle" data-menu aria-label="Toggle navigation" aria-expanded="${menuOpen || !navCompact}">${icon('menu')}</button>
      <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="#/">Workspace</a>${icon('chevron',13)}<span aria-current="page">${h(r.page?page:dashboardLabel)}</span></nav>
      <div class="top-actions">
        <div class="global-wrap"><label class="global-search">${icon('search',17)}<input id="global-search" type="search" placeholder="Search tickets…" aria-label="Search all accessible tickets" value="${h(globalQuery)}"><kbd>/</kbd></label><div id="search-popup">${globalResults(db)}</div></div>
        <div class="popup-wrap"><button class="icon-button bell" data-popup="notifications" aria-label="Notifications, ${unread} unread" aria-expanded="${popup==='notifications'}">${icon('bell',20)}${unread?`<i></i>`:''}</button>
        ${popup==='notifications'?`<div class="dropdown dropdown-notifications"><div class="dropdown-heading"><strong>Notifications</strong>${button('View all','#/notifications','','secondary compact')}</div>${notificationItems(db,true)}</div>`:''}</div>
        <div class="popup-wrap"><button class="account-button" data-popup="account" aria-label="Account menu" aria-expanded="${popup==='account'}">${avatar(db.user.name)}${icon('down',14)}</button>
        ${popup==='account'?`<div class="dropdown account-dropdown"><div class="dropdown-heading"><div><strong>${h(db.user.name)}</strong><small>${h(db.user.email)}</small></div></div>
        <a href="#/profile">${icon('user',17)}Profile settings</a><button data-logout>${icon('logout',17)}Sign out</button></div>`:''}</div>
      </div>
    </header><main id="content" class="content">${content(db,r)}</main></div></div>`
}
function render(focus=false) {
  const db=snapshot()
  const r=route()
  const signature=r.page+'?'+r.params
  if(signature!==lastRoute) {
    table.filters={}
    table.page=1
    lastRoute=signature
  }
  app.innerHTML=db?shell(db,r):loginView()
  if(focus) {
    window.scrollTo(0,0)
    document.querySelector('#content h1')?.focus({preventScroll:true})
  }
}

function renderResults() {
  const db=snapshot()
  const {page,params}=route()
  const results=document.querySelector('#ticket-results')
  if(db&&results) results.innerHTML=ticketResults(db,scopeTickets(db,page,params),table)
}
function download(name,blob) {
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function csvQuote(value) {
  const text=String(value)
  const safe=/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text)?"'"+text:text
  return '"'+safe.replaceAll('"','""')+'"'
}
const filesFrom = async files => {
  if(files.reduce((total,file)=>total+file.size,0)>350*1024) throw new Error('Choose attachments totaling 350 KB or less.')
  if(files.some(file=>!['application/pdf','image/png','image/jpeg','text/plain'].includes(file.type))) throw new Error('Choose PDF, PNG, JPEG, or plain-text files.')
  return Promise.all(files.map(file=>new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve({name:file.name,type:file.type,data:reader.result})
    reader.onerror=()=>reject(new Error('An attachment could not be read.'))
    reader.readAsDataURL(file)
  })))
}

window.addEventListener('hashchange',()=>{
  menuOpen=false
  popup=''
  globalQuery=''
  render(true)
})
app.addEventListener('submit',async event=>{
  const form=event.target
  if(!(form instanceof HTMLFormElement)) return
  event.preventDefault()
  const action=form.dataset.action
  if(!action) return
  const values=new FormData(form)
  const error=form.querySelector('.form-error')
  const submit=form.querySelector('[type=submit],button:not([type])')
  if(error) error.hidden=true
  if(submit) submit.disabled=true
  try {
    if(action==='login') {
      await signIn(String(values.get('email')),String(values.get('password')))
      if(location.hash!=='#/') location.hash='#/'
      else render(true)
      return
    }
    const payload=Object.fromEntries(values)
    payload.active=values.has('active')
    payload.private=values.has('private')
    const files=values.getAll('files').filter(file=>file instanceof File&&file.size)
    if(['create','edit','message'].includes(action)) payload.files=await filesFrom(files)
    const id=change(action,payload)
    if(action==='create'||action==='edit') {
      notify(action==='create'?'Ticket submitted successfully.':'Ticket updated.')
      location.hash='#/ticket/'+id
    } else if(action==='account'||action==='category') {
      notify(action==='account'?'Account saved.':'Category saved.')
      const parent='#/'+route().page
      if(location.hash===parent) render()
      else location.hash=parent
    } else {
      notify({message:payload.private?'Private note saved.':'Reply sent.', assign:'Assignment saved.', status:'Status updated.', profile:'Profile saved.', settings:'Settings saved.'}[action]??'Saved.')
      render()
    }
  } catch (reason) {
    if(error) {
      error.textContent=reason.name==='QuotaExceededError'?'Demo storage is full. Choose a smaller attachment.':reason.message
      error.hidden=false
    }
  } finally { if(submit) submit.disabled=false }
})
app.addEventListener('input',event=>{
  const target=event.target
  if(target.id==='global-search') {
    globalQuery=target.value
    document.querySelector('#search-popup').innerHTML=globalResults(snapshot())
  }
  if(target.closest('[data-filter]')&&target.name==='search') {
    table.filters.search=target.value
    table.page=1
    renderResults()
  }
})
app.addEventListener('change',event=>{
  const target=event.target
  if(target.closest('[data-filter]')&&target.name) {
    table.filters[target.name]=target.value
    table.page=1
    renderResults()
  }
  if(target.matches('[data-status]')) {
    const details=target.form.querySelector('[data-resolution]')
    details.hidden=target.value!=='Resolved'
    details.querySelector('textarea').required=!details.hidden
  }
  if(target.closest('[data-report]')&&target.name) {
    report[target.name]=target.value
    render()
    document.querySelector('[data-report] [name="'+target.name+'"]')?.focus()
  }
})
app.addEventListener('reset',event=>{
  if(!event.target.matches('[data-filter]')) return
  event.preventDefault()
  table.filters={}
  table.page=1
  render()
})
app.addEventListener('click', async event=>{
  const target=event.target.closest('button,a')
  if(!target) {
    if(popup&&!event.target.closest('.dropdown')) { popup='';render() }
    return
  }
  const d=target.dataset
  try {
    if(d.demo) {
      signInSample(d.demo)
      if(location.hash!=='#/') location.hash='#/'
      else render(true)
    } else if('logout' in d) {
      signOut()
      popup=''
      globalQuery=''
      if(location.hash!=='#/') location.hash='#/'
      else render()
    } else if('menu' in d) {
      if(matchMedia('(max-width: 900px)').matches) menuOpen=!menuOpen
      else { navCompact=!navCompact; localStorage.setItem('exceed.support.compact',navCompact?'yes':'no') }
      render()
      document.querySelector('[data-menu]')?.focus()
    } else if('close' in d) {
      menuOpen=false;render()
    } else if(d.popup) {
      popup=popup===d.popup?'':d.popup
      render()
      document.querySelector('[data-popup="'+d.popup+'"]')?.focus()
    } else if(d.sort) {
      table.direction=table.sort===d.sort&&table.direction==='asc'?'desc':'asc'
      table.sort=d.sort
      table.page=1
      renderResults()
      document.querySelector('[data-sort="'+d.sort+'"]')?.focus()
    } else if(d.page) {
      table.page=Number(d.page);renderResults()
    } else if(d.read) {
      change('read',{id:d.read==='all'?null:d.read});render()
    } else if(d.download!==undefined) {
      const file=snapshot().tickets.find(t=>t.id===d.ticket)?.files[Number(d.download)]
      if(file&&/^data:(application\/pdf|image\/png|image\/jpeg|text\/plain);base64,/i.test(file.data)) {
        const blob=await fetch(file.data).then(r=>r.blob())
        download(file.name,blob)
      }
    } else if('export' in d) {
      const rows=[['Group','Total tickets','Resolved','Overdue'], ...reportRows(snapshot(),report.kind,report.status)]
      download('exceed-ticket-report.csv',new Blob(['\uFEFF'+rows.map(row=>row.map(csvQuote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
    } else if('print' in d) window.print()
    else if(target.matches('a')&&target.hash===location.hash&&(menuOpen||popup||globalQuery)) {
      menuOpen=false;popup='';globalQuery='';render()
    }
  } catch (reason) { notify(reason.message) }
})
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&(popup||menuOpen||globalQuery)) {
    popup='';menuOpen=false;globalQuery='';render()
  }
  if(event.key==='/'&&!event.target.matches('input,textarea,select,[contenteditable]')) {
    const search=document.querySelector('#global-search')
    if(search) {event.preventDefault();search.focus()}
  }
})
document.querySelector('.skip').addEventListener('click',event=>{
  const main=document.querySelector('#content')
  if(!main) return
  event.preventDefault()
  main.tabIndex=-1
  main.focus()
})
render()
