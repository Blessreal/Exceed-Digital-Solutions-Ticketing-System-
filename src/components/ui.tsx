import { isPriority, priorityLabel, statusLabel, type Priority } from '../lib/service-desk'
import { useAction } from '../lib/async-state'
import { useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Flag, Inbox, X } from 'lucide-react'
import exceedMark from '../assets/Exceed Logo X.png'

export function Brand({ light = false }: { light?: boolean }) {
  return <div className={'brand ' + (light ? 'text-white' : 'text-blue-950')}>
    <span className="brand-mark"><img src={exceedMark} alt=""/></span>
    <span>EXCEED<small>DIGITAL SOLUTIONS</small></span>
  </div>
}

export function Title({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions}</header>
}

export function Panel({ title, children, actions, className }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return <section className={className ? 'panel ' + className : 'panel'}>{(title || actions) && <div className="panel-heading"><h2>{title}</h2>{actions}</div>}{children}</section>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function PriorityIcon({ value }: { value: Priority | null }) {
  return value ? <Flag size={14} className="priority-flag" data-priority={value.toLowerCase()} aria-hidden="true"/> : <X size={14} aria-hidden="true"/>
}

export function Badge({ value, label }: { value: string | null; label?: string }) {
  const priority = value === null || isPriority(value)
  const text = priority ? priorityLabel(value) : statusLabel(value)
  return <span className={'badge badge-' + (value ?? 'no-priority').toLowerCase().replaceAll(' ', '-') + (priority ? ' priority-badge' : '')}>
    {priority && <PriorityIcon value={value}/>}<span className="badge-label">{label ?? text}</span>
  </span>
}

export function Empty({ text = 'No records found.', icon: Icon = Inbox }: { text?: string; icon?: typeof Inbox }) {
  return <div className="empty"><Icon size={26} aria-hidden="true"/><p>{text}</p></div>
}

export function ErrorBox({ message }: { message: string }) {
  return message ? <div className="feedback error" role="alert"><AlertCircle size={17}/>{message}</div> : null
}

export function Loading() {
  return <div className="skeleton" role="status" aria-label="Loading"><span/><span/><span/></div>
}

export function ToastViewport() {
  const [message,setMessage] = useState('')
  useEffect(()=>{
    let timer:number|undefined
    const receive=(event:Event)=>{
      window.clearTimeout(timer)
      setMessage((event as CustomEvent<string>).detail)
      timer=window.setTimeout(()=>setMessage(''),3500)
    }
    window.addEventListener('exceed:toast',receive)
    return ()=>{window.clearTimeout(timer);window.removeEventListener('exceed:toast',receive)}
  },[])
  return message?<div className="feedback success toast-viewport" role="status"><CheckCircle2 size={16}/>{message}</div>:null
}

export function QueryState<T>({ query, children }: { query: { data: T | undefined; error: string; reload: () => void }; children: (data: T) => ReactNode }) {
  if (query.error) return <><ErrorBox message={query.error}/><button className="button secondary mt-3" onClick={query.reload}>Try again</button></>
  return query.data === undefined ? <Loading/> : children(query.data)
}

export function ActionFeedback({ action }: { action: ReturnType<typeof useAction> }) {
  return <><ErrorBox message={action.error}/>{action.message && <div className="feedback success" role="status">{action.message}</div>}</>
}
