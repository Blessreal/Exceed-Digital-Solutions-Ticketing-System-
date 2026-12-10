import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Command, Moon, Search, Sun, Ticket, UserRound, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { records, type Profile, type Ticket as TicketRecord } from './data'
import { demoData } from './demo'
import { ErrorBox, Loading, useQuery } from './ui'

type Theme = 'light' | 'dark'
function initialTheme(): Theme {
  const preference = localStorage.getItem('exceed.theme')
  return preference === 'light' || preference === 'dark' ? preference : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
export function ThemeToggle() {
  const [theme, setTheme] = useState(initialTheme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }, [theme])
  const ThemeIcon = theme === 'light' ? Moon : Sun
  const label = theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'
  return <button className="button secondary icon-button theme-toggle" aria-label={label} title={label} onClick={() => {
    const next = theme === 'light' ? 'dark' : 'light'
    localStorage.setItem('exceed.theme', next)
    setTheme(next)
  }}><ThemeIcon size={18}/></button>
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])
  return <dialog className="app-dialog" ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); close() }} onClick={event => {
    if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
    }
  }}>
    <div className="dialog-heading"><h2>{title}</h2><button className="button secondary icon-button" aria-label="Close dialog" onClick={close}><X size={17}/></button></div>
    {children}
  </dialog>
}

type CommandItem = { label: string; to: string; icon: typeof Ticket; context?: string }
export function CommandPalette({ profile, links, close, demo = false }: { profile: Profile; links: CommandItem[]; close: () => void; demo?: boolean }) {
  const [search, setSearch] = useState('')
  const [highlight, setHighlight] = useState(0)
  const navigate = useNavigate()
  const query = useQuery(async () => {
    if (demo) return { tickets: demoData(profile).tickets, users: [] }
    const [tickets, users] = await Promise.all([
      records<TicketRecord>('tickets', undefined, 'updated_at'),
      profile.role === 'admin' ? records<Profile>('profiles') : Promise.resolve([]),
    ])
    return { tickets, users }
  }, [profile.id, profile.role, demo])
  const term = search.trim().toLowerCase()
  const matches = links.filter(item => item.label.toLowerCase().includes(term))
  if (term && query.data) {
    matches.push(...query.data.tickets.filter(ticket => (ticket.number + ' ' + ticket.subject + ' ' + ticket.requester_name).toLowerCase().includes(term))
      .slice(0, 7).map(ticket => ({ label: ticket.subject, to: '/tickets/' + ticket.id, icon: Ticket, context: ticket.number })))
    matches.push(...query.data.users.filter(user => (user.full_name + ' ' + user.email).toLowerCase().includes(term))
      .slice(0, 4).map(user => ({ label: user.full_name, to: '/admin/users?search=' + encodeURIComponent(user.email), icon: UserRound, context: user.email })))
  }
  const index = Math.min(highlight, Math.max(0, matches.length - 1))
  return <Modal title="Search workspace" close={close}>
    <div className="command-input"><Search size={19}/><input autoFocus type="search" aria-label="Search tickets, people, and pages" value={search} placeholder="Search tickets, people, and pages…" onChange={event => {
      setSearch(event.target.value)
      setHighlight(0)
    }} onKeyDown={event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setHighlight((index + step + matches.length) % Math.max(1, matches.length))
      }
      if (event.key === 'Enter' && matches[index]) {
        event.preventDefault()
        navigate(matches[index].to)
        close()
      }
    }}/><kbd>Esc</kbd></div>
    <div className="command-results">
      {matches.map(({ label, to, icon: Icon, context }, position) => <Link key={to} className={index === position ? 'selected' : ''} onMouseEnter={() => setHighlight(position)} to={to} onClick={close}><Icon size={17}/><span>{label}</span>{context && <small>{context}</small>}</Link>)}
      {term && query.error && <ErrorBox message={query.error}/>}
      {term && !query.error && !query.data && <Loading/>}
      {term && query.data && !matches.length && <p className="p-4 text-sm muted">No matching tickets, people, or pages.</p>}
    </div>
    <div className="command-hint"><Command size={13}/> ↑ ↓ to navigate <span>Enter to open</span></div>
  </Modal>
}
