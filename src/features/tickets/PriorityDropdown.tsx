import { useRef } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { PriorityIcon } from '../../components/ui'
import { priorities, priorityLabel, type Priority } from '../../lib/service-desk'
import { useDetailsMenu } from '../../lib/dropdown-dismiss'

const options = [...priorities].reverse()

export function PriorityDropdown({ value, onChange, filter = false, inline = false, disabled = false }: {
  value: Priority | ''; onChange: (value: Priority | '') => void; filter?: boolean; inline?: boolean; disabled?: boolean
}) {
  const trigger = useRef<HTMLElement>(null)
  const dismiss = useDetailsMenu()

  function close(menu: HTMLDetailsElement) {
    menu.open = false
    trigger.current?.focus()
  }

  return <fieldset className={'field ' + (inline ? 'inline-priority' : '')} disabled={disabled}>
    {!inline && (filter ? <span>Priority</span> : <legend>Priority *</legend>)}
    <details {...dismiss} className="task-priority">
      <summary ref={trigger} aria-label={inline || filter ? 'Priority: ' + (value ? priorityLabel(value) : 'Select a priority') : undefined}
        aria-disabled={disabled} onClick={event => { if (disabled) event.preventDefault() }}>
        {value && <PriorityIcon value={value}/>}
        <span>{value ? priorityLabel(value) : filter ? 'All priorities' : 'Select a priority'}</span>
        <ChevronDown className="task-priority-caret" size={16} aria-hidden="true"/>
      </summary>
      <ul className="task-priority-options" aria-label="Priority options">
        {options.map(priority => <li key={priority}>
          <button type="button" aria-pressed={value === priority} onClick={event => {
            onChange(priority)
            const menu = event.currentTarget.closest('details')
            if (menu) close(menu)
          }}><PriorityIcon value={priority}/>{priorityLabel(priority)}{value === priority && <Check className="task-priority-check" size={15} aria-hidden="true"/>}</button>
        </li>)}
        {filter && value && <li><button type="button" onClick={event => {
          onChange('')
          const menu = event.currentTarget.closest('details')
          if (menu) close(menu)
        }}><PriorityIcon value={null}/>Clear priority filter</button></li>}
      </ul>
    </details>
  </fieldset>
}
