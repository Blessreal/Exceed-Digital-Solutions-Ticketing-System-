import type { FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { ActionFeedback, Field } from '../../components/ui'
import { useAction } from '../../lib/async-state'
import { deleteSpaceItem, saveSpaceItem, spaceAction } from '../../services/spaces'
import { spaceHref, type SpaceGroup } from './Spaces'

export type SpaceChange =
  | { kind: 'space'; action: 'duplicate' | 'archive' | 'restore' | 'delete'; space: SpaceGroup }
  | { kind: 'folder' | 'list'; action: 'create' | 'rename' | 'delete'; space: SpaceGroup; id?: string; name?: string; folderId?: string }

export function SpaceChangeDialog({ change, close, saved }: { change: SpaceChange; close: () => void; saved: (href?: string) => void }) {
  const action = useAction()
  const noun = change.kind[0].toUpperCase() + change.kind.slice(1)
  const verb = change.action[0].toUpperCase() + change.action.slice(1)
  const editable = change.action === 'create' || change.action === 'rename'
  const label = change.kind === 'space' ? change.space.name : change.name
  const title = verb + ' ' + noun

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (action.pending) return
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      if (change.kind === 'space') {
        const id = await spaceAction(change.space.id, change.action)
        saved(id ? spaceHref(id) : change.action === 'restore' ? spaceHref(change.space.id) : spaceHref())
      } else if (change.action === 'delete' && change.id) {
        await deleteSpaceItem(change.space.id, change.kind, change.id)
        saved(spaceHref(change.space.id))
      } else {
        const id = await saveSpaceItem({ spaceId: change.space.id, kind: change.kind, id: change.id,
          folderId: change.folderId, name: String(form.get('name')) })
        saved(spaceHref(change.space.id, undefined, change.kind === 'folder' ? { folder: id } : { list: id }))
      }
    }, title + ' complete.')
  }

  return <Modal title={title} pending={action.pending} close={close}><form className="form-stack p-5" onSubmit={submit}>
    {editable ? <Field label={noun + ' name'}><input name="name" required maxLength={60} defaultValue={change.name}/></Field>
      : <div><p>{verb} <strong>{label}</strong>?</p>
        {change.action === 'delete' && <p className="space-help">{change.kind === 'folder' ? 'Lists in this Folder will move directly under the Space.'
          : change.kind === 'list' ? 'Tickets will stay in the Space.'
          : 'Move all linked tickets, including archived tickets, before deleting.'}</p>}
        {change.action === 'duplicate' && <p className="space-help">Copies the Space settings, Folders, and Lists.</p>}
      </div>}
    <ActionFeedback action={action}/>
    <div className="space-dialog-footer"><button type="button" className="button secondary" onClick={close} disabled={action.pending}>Cancel</button>
      <button type="submit" className="button primary" disabled={action.pending}>{editable ? 'Save' : verb}</button></div>
  </form></Modal>
}
