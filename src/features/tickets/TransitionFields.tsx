import { Field } from '../../components/ui'
import type { Status } from '../../lib/service-desk'

export function startsWork(from: Status, to?: Status) {
  return from === 'Open' && to === 'Assigned'
}

export function TransitionFields({ from, status }: { from: Status; status?: Status }) {
  if (startsWork(from, status)) return null
  return <>
    {status === 'Resolved' && <>
      <Field label="Resolution summary"><textarea name="resolution" required maxLength={10000}/></Field>
      <Field label="Actions taken"><textarea name="actions" required maxLength={10000}/></Field>
    </>}
    <Field label={status === 'On Hold' ? 'Revision note *' : 'Remarks'}>
      <textarea name="remarks" rows={2} required={status === 'On Hold'} maxLength={2000}/>
    </Field>
  </>
}
