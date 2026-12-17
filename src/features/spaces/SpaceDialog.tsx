import { useDetailsMenu } from '../../lib/dropdown-dismiss'
import { useState, type FormEvent } from 'react'
import { Blocks, Briefcase, Code2, Plus, Search, Sparkles, X } from 'lucide-react'
import { Avatar } from '../../components/Overview'
import { AvailabilityAvatar } from '../../components/AvailabilityAvatar'
import { Modal } from '../../components/Modal'
import { ActionFeedback, Field, QueryState } from '../../components/ui'
import { useAction, useQuery } from '../../lib/async-state'
import { roles, type Profile } from '../../lib/service-desk'
import type { SpacePermission, TeamGroup } from '../../lib/spaces'
import { isPrivateSpace, permissionFor, spaceColors, spaceIcons, spacePermissions } from '../../lib/spaces'
import { records } from '../../services/workspace'
import type { SpaceChange } from './SpaceChangeDialog'
import { saveSpace } from '../../services/spaces'

const icons = { layers: Blocks, briefcase: Briefcase, code: Code2, sparkles: Sparkles }

export function SpaceMark({ icon, color }: { icon?: string; color?: string }) {
  const Icon = icons[spaceIcons.find(value => value === icon) ?? 'layers']
  return <span className="space-mark" data-color={color ?? 'stream'} aria-hidden="true"><Icon size={15}/></span>
}

export function SpaceDialog({ group, close, saved, openAction }: {
  group?: TeamGroup; close: () => void; saved: (id: string) => void; openAction: (change: SpaceChange) => void
}) {
  const action = useAction()
  const dismissAppearance = useDetailsMenu()
  const [icon, setIcon] = useState(group?.icon ?? 'layers')
  const [color, setColor] = useState(group?.color ?? 'stream')
  const [privateSpace, setPrivate] = useState(group ? isPrivateSpace(group) : false)
  const [permission, setPermission] = useState<SpacePermission>(group ? permissionFor(group) : 'full-edit')
  const [invited, setInvited] = useState(group?.memberIds ?? [])
  const roster = useQuery(async () => {
    if (!group) return []
    const people = await records<Profile>('profiles')
    return people.sort((a, b) => a.full_name.localeCompare(b.full_name))
  }, [group?.id])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (action.pending) return
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      const space = await saveSpace({ id: group?.id, name: String(form.get('name')), description: String(form.get('description')),
        icon, color, isPrivate: privateSpace, permission, memberIds: group ? invited : [] })
      saved(space.id)
    }, group ? 'Space updated.' : 'Space created.')
  }

  return <Modal title={group ? 'Manage Space' : 'Create a Space'} className="space-editor" close={close} pending={action.pending}>
    <form onSubmit={submit} className="form-stack p-5">
      <div className={group ? 'space-editor-grid' : undefined}>
        <section className="form-stack space-editor-details" aria-labelledby="space-details-heading">
          <h3 id="space-details-heading">Space details</h3>
      <div className="space-editor-name">
        <details {...dismissAppearance} className="space-icon-picker">
          <summary aria-label="Choose Space icon and color" title="Choose icon and color"><SpaceMark icon={icon} color={color}/></summary>
          <div className="space-icon-options">
            <fieldset><legend>Icon</legend><div>{spaceIcons.map(value => <button type="button" key={value} aria-label={(value === 'layers' ? 'Blocks' : value) + ' icon'} aria-pressed={icon === value} onClick={() => setIcon(value)}><SpaceMark icon={value} color={color}/></button>)}</div></fieldset>
            <fieldset><legend>Color</legend><div>{spaceColors.map(value => <button type="button" className="space-color-option" key={value} aria-label={value + ' color'} aria-pressed={color === value} onClick={() => setColor(value)}><span className="space-mark" data-color={value}/></button>)}</div></fieldset>
          </div>
        </details>
        <Field label="Space name *"><input name="name" maxLength={60} required defaultValue={group?.name}/></Field>
      </div>
      <Field label="Description"><textarea name="description" rows={3} maxLength={240} defaultValue={group?.description}/></Field>
      <Field label="Default permission">
        <select value={permission} aria-describedby="space-permission-help" onChange={event => setPermission(event.target.value as SpacePermission)}>
          {(Object.keys(spacePermissions) as SpacePermission[]).map(value => <option key={value} value={value}>{spacePermissions[value].label}</option>)}
        </select>
      </Field>
      <p id="space-permission-help" className="space-help">{spacePermissions[permission].help}</p>
      <div className="space-private-row">
        <div><strong>Make private</strong><p id="space-privacy-help" className="space-help">{privateSpace ? 'Only active members and Admins can open this private Space.' : 'Staff can browse this Space after they are added as members.'}</p></div>
        <button className="space-switch" type="button" role="switch" aria-label="Make private" aria-describedby="space-privacy-help" aria-checked={privateSpace} onClick={() => setPrivate(!privateSpace)}><span/></button>
      </div>
        </section>
        {group && <section className="form-stack space-editor-people" aria-labelledby="space-people-heading">
          <h3 id="space-people-heading">People</h3>
          <QueryState query={roster}>{people => <SpacePeople people={people}
            selected={invited} onChange={setInvited}/>}</QueryState>
        </section>}
      </div>
      <ActionFeedback action={action}/>
      <div className="space-editor-footer" role="group" aria-label="Space actions">
        {group && <>
          {(['folder', 'list'] as const).map(kind => <button type="button" key={kind} disabled={action.pending} className="button secondary" onClick={() =>
            openAction({ kind, action: 'create', space: group })}>{kind === 'folder' ? 'New Folder' : 'New List'}</button>)}
          {(['duplicate', 'archive'] as const).map(operation => <button type="button" key={operation} disabled={action.pending} className="button secondary" onClick={() =>
            openAction({ kind: 'space', action: operation, space: group })}>{operation[0].toUpperCase() + operation.slice(1)} Space</button>)}
          <button type="button" className="button secondary space-editor-delete" disabled={action.pending}
            onClick={() => openAction({ kind: 'space', action: 'delete', space: group })}>Delete Space</button>
        </>}
        <button type="button" className="button secondary" onClick={close} disabled={action.pending}>Cancel</button>
        <button type="submit" className="button primary" disabled={action.pending}>{group ? 'Save changes' : 'Create Space'}</button>
      </div>
    </form>
  </Modal>
}

function SpacePeople({ people, selected, onChange }: {
  people: Profile[]; selected: string[]; onChange: (ids: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState('')
  const members = people.filter(person => selected.includes(person.id))
  const unavailable = selected.filter(id => !people.some(person => person.id === id))
  const term = search.trim().toLowerCase()
  const choices = people.filter(person => person.active && person.role === 'staff' && !selected.includes(person.id) &&
    [person.full_name, person.email].some(value => value.toLowerCase().includes(term)))

  function row(person: Profile, add: boolean) {
    const Icon = add ? Plus : X
    const label = (add ? 'Add ' : 'Remove ') + person.full_name
    return <li key={person.id}>
      {person.role === 'staff' ? <AvailabilityAvatar id={person.id} name={person.full_name} photo={person.avatar_url} mini/>
        : <Avatar name={person.full_name} photo={person.avatar_url} mini/>}
      <span className="space-person-name"><strong title={person.full_name}>{person.full_name}</strong>
        <small>{roles[person.role]}</small></span>
      <button type="button" className="button secondary icon-button" aria-label={label} title={label} onClick={() => {
        onChange(add ? [...selected, person.id] : selected.filter(id => id !== person.id))
        setFeedback(person.full_name + (add ? ' added.' : ' removed.'))
      }}><Icon size={15} aria-hidden="true"/></button>
    </li>
  }

  return <>
    <div>
      <h4>Members ({selected.length})</h4>
      {selected.length ? <ul className="space-people-list" aria-label="Current members">
        {members.map(person => row(person, false))}
        {unavailable.map(id => <li key={id}>
          <span className="space-person-name">Unavailable member</span>
          <button type="button" className="button secondary icon-button" aria-label="Remove unavailable member"
            onClick={() => { onChange(selected.filter(member => member !== id)); setFeedback('Unavailable member removed.') }}>
            <X size={15} aria-hidden="true"/>
          </button>
        </li>)}
      </ul>
        : <p className="space-help">No members added yet.</p>}
    </div>
    <Field label="Add people"><div className="search-input"><Search size={16} aria-hidden="true"/><input type="search" value={search}
      placeholder="Search staff by name or email" onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} onChange={event => setSearch(event.target.value)}/></div></Field>
    {choices.length ? <ul className="space-people-list" aria-label="Available staff">{choices.map(person => row(person, true))}</ul>
      : <p className="space-help">{term ? 'No matching staff.' : 'No additional active staff available.'}</p>}
    <p className="space-help" role="status" aria-live="polite">{feedback ? feedback + ' Save the Space to confirm membership.' : 'Membership changes are applied when you save.'}</p>
  </>
}
