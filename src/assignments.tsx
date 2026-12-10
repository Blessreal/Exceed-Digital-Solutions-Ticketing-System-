import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRightLeft } from 'lucide-react'
import { Avatar } from './dashboard'
import { openTicket, records, rpc, type Department, type Profile, type Staff, type Ticket } from './data'
import { ActionFeedback, Badge, Empty, Field, Panel, QueryState, Title, useAction, useQuery } from './ui'
import { Modal } from './workspace'

export function Assignments() {
  const [params,setParams] = useSearchParams()
  const [mode,setMode] = useState<'unassigned'|'assigned'>('unassigned')
  const [confirmation,setConfirmation] = useState<{ ticket: Ticket; staff: Staff; remarks: string }>()
  const action = useAction()
  const query = useQuery(async()=>{
    const [tickets,staff,profiles,departments] = await Promise.all([
      records<Ticket>('tickets',undefined,'created_at'),rpc<Staff[]>('staff_workload'),records<Profile>('profiles'),records<Department>('departments'),
    ])
    return { tickets:tickets.filter(openTicket),staff,profiles,departments }
  })
  return <><Title title="Ticket Assignments" description="Review open work and assign it based on staff availability."/>
    <QueryState query={query}>{({ tickets,staff,profiles,departments })=>{
      const queue=tickets.filter(ticket=>mode==='assigned'?ticket.assignee_id:!ticket.assignee_id)
      const selected=queue.find(ticket=>ticket.id===params.get('ticket')) ?? queue[0]
      const staffChoices=staff.filter(person=>person.id!==selected?.assignee_id)
      const maximum=Math.max(1,...staffChoices.map(person=>person.active_count))
      function submit(event:FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form=new FormData(event.currentTarget)
        const person=staffChoices.find(item=>item.id===form.get('staff'))
        if(selected&&person) setConfirmation({ticket:selected,staff:person,remarks:String(form.get('remarks')??'')})
      }
      return <div className="assignment-grid">
        <Panel title="Ticket queue" actions={<div className="segmented"><button aria-pressed={mode==='unassigned'} onClick={()=>setMode('unassigned')}>Unassigned</button><button aria-pressed={mode==='assigned'} onClick={()=>setMode('assigned')}>Assigned</button></div>}>
          {queue.length?<div className="assignment-queue">{queue.map(ticket=><button type="button" key={ticket.id} className={selected?.id===ticket.id?'current':''} aria-pressed={selected?.id===ticket.id} onClick={()=>setParams({ticket:ticket.id})}>
            <span><strong>{ticket.subject}</strong><small>{ticket.number} · {ticket.department_name}</small></span><Badge value={ticket.priority}/>
          </button>)}</div>:<Empty text={mode==='assigned'?'No active assigned tickets.':'No tickets are waiting for assignment.'}/>}
        </Panel>
        <Panel title={selected?.subject ?? 'Assignment details'} actions={selected&&<Link className="text-link" to={'/tickets/'+selected.id}>Open ticket</Link>}>
          {selected?<form className="form-stack p-5" onSubmit={submit} key={selected.id}>
            <div className="flex flex-wrap gap-2"><Badge value={selected.status}/><Badge value={selected.priority}/></div><p className="muted whitespace-pre-wrap wrap-anywhere">{selected.description}</p>
            <fieldset className="staff-options"><legend>Support staff</legend>
              {staffChoices.length?staffChoices.map(person=>{
                const department=departments.find(item=>item.id===profiles.find(profile=>profile.id===person.id)?.department_id)
                return <label key={person.id}><input type="radio" name="staff" value={person.id} required/><Avatar name={person.full_name}/><span><strong>{person.full_name}</strong><small>{department?.name ?? 'No department'} · {person.active_count} active</small></span><progress value={person.active_count} max={maximum} aria-label={'Current workload for '+person.full_name}/></label>
              }):<Empty text="There are no other active support staff available."/>}
            </fieldset>
            <Field label="Assignment remarks"><textarea name="remarks" rows={3} maxLength={2000}/></Field>
            <button className="button primary self-start" disabled={!staffChoices.length}><ArrowRightLeft size={17}/> Review assignment</button>
          </form>:<Empty text="Select a ticket to review its assignment."/>}
        </Panel>
      </div>
    }}</QueryState>
    {confirmation&&<Modal title={confirmation.ticket.assignee_id?'Confirm reassignment':'Confirm assignment'} close={()=>setConfirmation(undefined)}>
      <div className="form-stack p-5"><p>Assign {confirmation.ticket.number} to <strong>{confirmation.staff.full_name}</strong>?</p><ActionFeedback action={action}/>
        <div className="flex gap-2"><button className="button primary" disabled={action.pending} onClick={()=>action.run(async()=>{
          await rpc('assign_ticket',{p_ticket:confirmation.ticket.id,p_staff:confirmation.staff.id,p_remarks:confirmation.remarks})
          setConfirmation(undefined);query.reload()
        })}>{action.pending?'Assigning…':'Confirm assignment'}</button><button className="button secondary" onClick={()=>setConfirmation(undefined)}>Cancel</button></div>
      </div>
    </Modal>}
  </>
}
