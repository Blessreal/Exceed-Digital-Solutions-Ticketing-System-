import { useDropdownDismiss } from '../../lib/dropdown-dismiss'
import { useId, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { AvailabilityAvatar } from '../../components/AvailabilityAvatar'
import { Field } from '../../components/ui'
import type { TicketKind } from '../../lib/service-desk'
import type { ticketRoutingOptions } from '../../services/workspace'

type Ownership = Awaited<ReturnType<typeof ticketRoutingOptions>>

export function TicketOwnershipFields({ options, space, assignees, changeSpace, changeAssignees, kind }: {
  kind: TicketKind; options: Ownership; space: string; assignees: string[]; changeSpace: (space: string) => void; changeAssignees: (ids: string[]) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const dismiss = useDropdownDismiss<HTMLDivElement>(() => setOpen(false), open)
  const [search, setSearch] = useState('')
  const group = options.spaces.find(item => item.id === space)
  const individual = kind === 'individual'
  const members = options.people.filter(person => group?.memberIds.includes(person.id))
  const people = individual ? options.people : members
  const selected = assignees.flatMap(id => people.filter(person => person.id === id))
  const term = search.trim().toLowerCase()
  const matches = people.filter(person => !assignees.includes(person.id) && (person.full_name + ' ' + person.email).toLowerCase().includes(term))
  function select(id: string) {
    changeAssignees([...assignees, id])
    setSearch('')
    document.getElementById(searchId)?.focus()
  }
  const searchId = id + '-assignees'
  return <>
    {!individual && <Field label="Space *"><select name="space" required value={group?.id ?? ''} onChange={event => {
      const next = options.spaces.find(item => item.id === event.target.value)
      changeSpace(event.target.value)
      changeAssignees(options.people.filter(person => next?.memberIds.includes(person.id)).map(person => person.id))
      setSearch('')
    }}>
      <option value="" disabled>Select a Space</option>
      {options.spaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></Field>}
    <div {...dismiss} className="field" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault()
        document.getElementById(searchId)?.focus()
        setOpen(false)
      }
    }}>
      <label htmlFor={searchId}>{individual ? 'Assignees *' : 'Group assignees *'}</label>
      {!individual && group && <small className="muted">{members.length > 1 ? 'Select at least two members.' : members.length ? 'This Space has one eligible staff member.' : 'Add active Staff in Manage Space before assigning a group ticket.'}</small>}
      {!!selected.length && <ul className="task-chips" aria-label="Selected assignees">{selected.map(person => <li key={person.id}>
        <AvailabilityAvatar id={person.id} name={person.full_name} photo={person.avatar_url} mini/>{person.full_name}
        <button type="button" aria-label={'Remove ' + person.full_name} onClick={() => changeAssignees(assignees.filter(id => id !== person.id))}><X size={14} aria-hidden="true"/></button>
      </li>)}</ul>}
      <input id={searchId} type="search" value={search} disabled={!individual && !group} placeholder={individual || group ? 'Search by name or email' : 'Select a Space first'}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={event => { setSearch(event.target.value); setOpen(true) }}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault()
            if (open && matches.length) select(matches[0].id)
            else setOpen(true)
          }
        }}/>
      {open && (individual || group) && <ul className="task-people" aria-label="Available assignees">
        {matches.map(person => <li key={person.id}><button type="button" onClick={() => select(person.id)}>
          <AvailabilityAvatar id={person.id} name={person.full_name} photo={person.avatar_url} mini/><span className="task-person-label">{person.full_name}<small>{person.email}</small></span><Plus size={16} aria-hidden="true"/>
        </button></li>)}
        {!matches.length && <li className="muted p-2">{term ? 'No matching staff.' : 'No additional staff available.'}</li>}
      </ul>}
    </div>
  </>
}
