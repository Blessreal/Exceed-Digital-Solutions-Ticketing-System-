import { useRef, useState, type FormEvent } from 'react'
import { ActionFeedback } from '../../components/ui'
import { Modal } from '../../components/Modal'
import { useAction } from '../../lib/async-state'
import { allowedTransitions, canEditTicket, statusLabel, type Role, type Settings, type Status, type Ticket } from '../../lib/service-desk'
import { rpc } from '../../services/workspace'
import { TransitionFields } from './TransitionFields'
import { Kanban } from './Tickets'
import './staff-ticket-board.css'

type Move = { ticket: Ticket; status: Status }

export function StaffTicketBoard({ tickets, settings, role, viewerId, reload }: {
  tickets: Ticket[]; settings: Settings; role: Role; viewerId: string; reload: () => void
}) {
  const [resolution, setResolution] = useState<Move>()
  const saving = useRef(false)
  const action = useAction()

  async function save(move: Move, details?: FormData) {
    if (saving.current) return
    saving.current = true
    try {
      await action.run(async () => {
        await rpc('change_ticket_status', {
          p_ticket: move.ticket.id,
          p_status: move.status,
          p_resolution: details?.get('resolution'),
          p_actions: details?.get('actions'),
          p_remarks: details?.get('remarks'),
        })
        setResolution(undefined)
        reload()
      }, 'Ticket moved to ' + statusLabel(move.status) + '.')
    } finally {
      saving.current = false
    }
  }

  function moveTicket(move: Move) {
    if (saving.current || resolution || !canEditTicket(move.ticket, { id: viewerId, role }) || !allowedTransitions(move.ticket, role).includes(move.status)) return
    if (move.status === 'Resolved' || move.status === 'On Hold') setResolution(move)
    else void save(move)
  }

  function submitResolution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resolution) void save(resolution, new FormData(event.currentTarget))
  }

  function closeResolution() {
    if (!saving.current) setResolution(undefined)
  }

  return <>
    {!resolution && action.error && <div className="px-4 pt-3"><ActionFeedback action={action}/></div>}
    <Kanban tickets={tickets} role={role} settings={settings} viewerId={viewerId} onMove={moveTicket} staffBoard/>
    {resolution && <Modal title={'Move to ' + statusLabel(resolution.status)} close={closeResolution}>
      <form className="form-stack p-5" onSubmit={submitResolution}>
        <p>{resolution.ticket.number} · {resolution.ticket.subject}</p>
        <TransitionFields from={resolution.ticket.status} status={resolution.status}/>
        <ActionFeedback action={action}/>
        <div className="flex gap-2">
          <button className="button primary" disabled={action.pending}>Confirm move</button>
          <button className="button secondary" type="button" disabled={action.pending} onClick={closeResolution}>Cancel</button>
        </div>
      </form>
    </Modal>}
  </>
}
