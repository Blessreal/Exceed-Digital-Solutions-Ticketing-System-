import { Modal } from '../components/Modal'
import { useRef, useState } from 'react'
import { Command, Plus, Search, Ticket, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { records } from '../services/workspace'
import { type Profile, type Ticket as TicketRecord } from '../lib/service-desk'
import { ErrorBox, Loading } from '../components/ui'
import { useQuery } from '../lib/async-state'

type CommandItem = { label: string; icon: typeof Ticket; context?: string } & ({ to: string } | { run: () => void })
export function CommandPalette({ profile, links, createTicket, close }: { profile: Profile; links: CommandItem[]; createTicket?: () => void; close: () => void }) {
  const searchInput = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [highlight, setHighlight] = useState(0)
  const navigate = useNavigate()
  const query = useQuery(async () => {
    const [tickets, users] = await Promise.all([
      records<TicketRecord>('tickets', undefined, 'updated_at'),
      profile.role === 'admin' ? records<Profile>('profiles') : Promise.resolve([]),
    ])
    return { tickets, users }
  }, [profile.id, profile.role])
  const term = search.trim().toLowerCase()
  const items = createTicket ? [...links, { label: 'Create task', icon: Plus, run: createTicket }] : links
  const matches = items.filter(item => item.label.toLowerCase().includes(term))
  if (term && query.data) {
    matches.push(...query.data.tickets.filter(ticket => (ticket.number + ' ' + ticket.subject + ' ' + ticket.requester_name).toLowerCase().includes(term))
      .slice(0, 7).map(ticket => ({ label: ticket.subject, to: '/tickets/' + ticket.id, icon: Ticket, context: ticket.number })))
    matches.push(...query.data.users.filter(user => (user.full_name + ' ' + user.email).toLowerCase().includes(term))
      .slice(0, 4).map(user => ({ label: user.full_name, to: '/admin/users?search=' + encodeURIComponent(user.email), icon: UserRound, context: user.email })))
  }
  const index = Math.min(highlight, Math.max(0, matches.length - 1))
  return <Modal title="Search workspace" close={close} initialFocus={searchInput}>
    <div className="command-input"><Search size={19}/><input ref={searchInput} type="search" aria-label="Search tickets, people, and pages" value={search} placeholder="Search tickets, people, and pages…" onChange={event => {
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
        const match = matches[index]
        if ('to' in match) { navigate(match.to); close() }
        else match.run()
      }
    }}/><kbd>Esc</kbd></div>
    <div className="command-results">
      {matches.map((item, position) => {
        const { label, icon: Icon, context } = item
        const props = { className: index === position ? 'selected' : '', onMouseEnter: () => setHighlight(position) }
        const content = <><Icon size={17}/><span>{label}</span>{context && <small>{context}</small>}</>
        return 'to' in item
          ? <Link key={item.to} {...props} to={item.to} onClick={close}>{content}</Link>
          : <button key={label} type="button" {...props} onClick={item.run}>{content}</button>
      })}
      {term && query.error && <ErrorBox message={query.error}/>}
      {term && !query.error && !query.data && <Loading/>}
      {term && query.data && !matches.length && <p className="p-4 text-sm muted">No matching tickets, people, or pages.</p>}
    </div>
    <div className="command-hint"><Command size={13}/> ↑ ↓ to navigate <span>Enter to open</span></div>
  </Modal>
}
