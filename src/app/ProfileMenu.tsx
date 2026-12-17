import { useState, type ReactNode } from 'react'
import { Archive, ClipboardList, Keyboard, Settings } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { ActionFeedback, Empty, Field, Panel, QueryState, Title } from '../components/ui'
import { useAction, useQuery } from '../lib/async-state'
import { dateLabel } from '../lib/dates'
import type { Profile, Ticket } from '../lib/service-desk'
import { changeAccountPassword } from '../services/auth'
import { records, rpc } from '../services/workspace'
import { isInboxArchived, readInboxPreferences, restoreInboxItem } from '../features/notifications/inboxPreferences'
import type { useNotifications } from '../features/notifications/Notifications'
import { availabilityLabels, type Availability } from '../lib/availability'
import { AvailabilityDot } from '../components/AvailabilityAvatar'
import { hostedWorkspace } from '../services/supabase'

export type ProfileDialogKind = 'settings' | 'shortcuts'

export function ProfileMenu({ profile, availability, availabilityFeedback, availabilityPending, onAvailabilityChange, close, openDialog, signOut }: {
  profile: Profile; availability: Availability; onAvailabilityChange: (value: Availability) => void
  availabilityFeedback: ReactNode; availabilityPending: boolean
  close: () => void; openDialog: (kind: ProfileDialogKind) => void; signOut: ReactNode
}) {
  return <div className="account-popup panel" id="profile-menu">
    <div><strong>{profile.full_name}</strong><small>{profile.email}</small></div>
    <label className="profile-availability">
      <span><AvailabilityDot availability={availability}/> Availability</span>
      <select value={availability} disabled={availabilityPending} onChange={event => onAvailabilityChange(event.target.value as Availability)}>
        {Object.entries(availabilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    {availabilityFeedback}
    <button className="profile-menu-item" type="button" onClick={() => openDialog('settings')}><Settings size={16}/> Account settings</button>
    <button className="profile-menu-item" type="button" onClick={() => openDialog('shortcuts')}><Keyboard size={16}/> Keyboard shortcuts</button>
    <Link className="profile-menu-item" to="/archived" onClick={close}><Archive size={16}/> Archived</Link>
    <Link className="profile-menu-item" to={profile.role === 'admin' ? '/admin/activity' : '/activity'} onClick={close}><ClipboardList size={16}/> Activity Log</Link>
    {signOut}
  </div>
}

export function ProfileDialog({ kind, profile, saveName, close }: {
  kind: ProfileDialogKind; profile: Profile; saveName: (name: string) => Promise<string>; close: () => void
}) {
  const action = useAction()
  const nameAction = useAction()
  const [name, setName] = useState(() => profile.full_name === profile.email ? '' : profile.full_name)
  const trimmedName = name.trim()
  const canSaveName = Boolean(trimmedName) && trimmedName !== profile.full_name.trim() && !nameAction.pending && !action.pending
  if (kind === 'shortcuts') return <Modal className="profile-dialog" title="Keyboard shortcuts" close={close}>
    <dl className="profile-shortcuts p-5">
      <dt><kbd>Ctrl+K</kbd></dt><dd>Open workspace search</dd>
      <dt><kbd>J</kbd> / <kbd>K</kbd></dt><dd>Focus the next or previous Inbox item</dd>
      <dt><kbd>Enter</kbd></dt><dd>Open the focused Inbox item or search result</dd>
      <dt><kbd>E</kbd></dt><dd>Mark the focused Inbox item as read and archive it</dd>
      <dt><kbd>Esc</kbd></dt><dd>Close a menu or dialog, or return to the Inbox list</dd>
    </dl>
  </Modal>

  return <Modal className="profile-dialog" title="Account settings" close={close} pending={action.pending || nameAction.pending}>
    {hostedWorkspace && <form className="form-stack px-5 pt-5" onSubmit={event => {
      event.preventDefault()
      if (!canSaveName) return
      void nameAction.run(async () => {
        setName(await saveName(trimmedName))
      }, 'Name saved.')
    }}>
      <Field label="Name"><input name="name" autoComplete="name" value={name} maxLength={120}
        required disabled={nameAction.pending} onChange={event => setName(event.target.value)}/></Field>
      <Field label="Email"><input type="email" value={profile.email} readOnly/></Field>
      <ActionFeedback action={nameAction}/>
      <button className="button primary profile-save-button self-start" disabled={!canSaveName}>
        {nameAction.pending ? 'Saving…' : 'Save name'}
      </button>
    </form>}
    <form className="form-stack p-5" onSubmit={event => {
      event.preventDefault()
      if (nameAction.pending) return
      const form = event.currentTarget
      const values = new FormData(form)
      void action.run(async () => {
        await changeAccountPassword(String(values.get('current')), String(values.get('password')))
        form.reset()
      }, 'Password updated.')
    }}>
      {!hostedWorkspace && <dl className="detail-list"><dt>Name</dt><dd>{profile.full_name}</dd><dt>Email</dt><dd>{profile.email}</dd></dl>}
      <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required/></Field>
      <Field label="New password"><input name="password" type="password" autoComplete="new-password" minLength={12} required/></Field>
      <ActionFeedback action={action}/>
      <button className="button primary self-start" disabled={action.pending || nameAction.pending}>Change password</button>
    </form>
  </Modal>
}

function ArchivedDirectory() {
  const query = useQuery(() => rpc('list_directory_archive'), [], true)
  const action = useAction()
  return <QueryState query={query}>{entries => <>
    <ActionFeedback action={action}/>
    {(['user', 'category'] as const).map(kind => {
      const title = { user: 'Users', category: 'Categories' }[kind]
      const items = entries.filter(item => item.kind === kind)
      return <Panel key={kind} title={'Archived ' + title}>{items.length ? <ul className="profile-archive-list">{items.map(item => <li key={item.id}>
        <div><strong>{item.name}</strong><small>Archived by {item.archive.actor_name} · {dateLabel(item.archive.archived_at)}</small>
          <p className="archive-reason">{item.archive.reason}</p></div>
        <button type="button" className="button secondary" aria-label={'Restore ' + item.name} disabled={action.pending} onClick={() => {
          void action.run(() => rpc('restore_directory_record', { p_id: item.id, p_kind: kind }), 'Record restored.')
        }}>Restore</button>
      </li>)}</ul> : <Empty text={'No archived ' + title.toLowerCase() + '.'}/>}</Panel>
    })}
  </>}</QueryState>
}

export function Archived({ profile, inbox }: { profile: Profile; inbox: ReturnType<typeof useNotifications> }) {
  const action = useAction()
  const cleanup = useAction()
  const [confirmCleanup, setConfirmCleanup] = useState(false)
  const query = useQuery(() => records<Ticket>('tickets', undefined, 'archived_at', true), [profile.id], true)
  const [preferences, setPreferences] = useState(() => readInboxPreferences(profile.id))
  return <>
    <Title title="Archived" actions={profile.role === 'admin' &&
      <button type="button" className="button secondary" onClick={() => setConfirmCleanup(true)}>Clear archive and activity</button>}/>
    <div className="form-stack">
      <ActionFeedback action={action}/>
      <QueryState query={query}>{tickets => {
        const archived = tickets.filter(ticket => ticket.archived_at)
        const statuses = new Map(tickets.map(ticket => [ticket.id, ticket.status]))
        return <>
          <Panel title="Archived tickets">{archived.length ? <ul className="profile-archive-list">{archived.map(ticket => <li key={ticket.id}>
            <div><Link className="text-link" to={'/tickets/' + ticket.id}>{ticket.subject}</Link><small>{ticket.number} · {dateLabel(ticket.archived_at!)}</small></div>
            {profile.role === 'admin' && <button type="button" className="button secondary" aria-label={'Restore ticket ' + ticket.subject} disabled={action.pending}
              onClick={() => void action.run(() => rpc('restore_ticket', { p_ticket: ticket.id }), 'Ticket restored.')}>Restore</button>}
          </li>)}</ul> : <Empty text="No archived tickets."/>}</Panel>
          <Panel title="Archived Inbox items"><QueryState query={inbox}>{items => {
            const archivedItems = items.filter(item => isInboxArchived(preferences, item.id, statuses.get(item.ticket_id)))
            return archivedItems.length ? <ul className="profile-archive-list">{archivedItems.map(item => <li key={item.id}>
              <div><strong>{item.title}</strong><small>{item.message}</small></div>
              <button className="button secondary" type="button" aria-label={'Restore Inbox item ' + item.message} disabled={action.pending}
                onClick={() => void action.run(async () => setPreferences(restoreInboxItem(profile.id, item.id)), 'Inbox item restored.')}>Restore</button>
            </li>)}</ul> : <Empty text="No archived Inbox items."/>
          }}</QueryState></Panel>
        </>
      }}</QueryState>
      {profile.role === 'admin' && <ArchivedDirectory/>}
    </div>
    {confirmCleanup && <Modal title="Clear archive and activity" pending={cleanup.pending} close={() => setConfirmCleanup(false)}>
      <form className="form-stack p-5" onSubmit={event => {
        event.preventDefault()
        if (cleanup.pending) return
        void cleanup.run(async () => {
          await rpc('purge_archive_and_activity')
          setPreferences(readInboxPreferences(profile.id))
          setConfirmCleanup(false)
        }, 'Archive and activity cleared.')
      }}>
        <p>{hostedWorkspace
          ? 'Permanently remove archived records and clear hosted activity and resolved history entries. Current ownership, conversations, resolutions, and history needed for review attachments are retained.'
          : 'Permanently remove archived records and clear workspace activity, assignment history, and status history in this browser. Current ticket ownership, conversations, and resolutions are retained.'}</p>
        <ActionFeedback action={cleanup}/>
        <div className="flex flex-wrap gap-2">
          <button className="button primary" disabled={cleanup.pending}>Clear permanently</button>
          <button type="button" className="button secondary" disabled={cleanup.pending} onClick={() => setConfirmCleanup(false)}>Cancel</button>
        </div>
      </form>
    </Modal>}
  </>
}
