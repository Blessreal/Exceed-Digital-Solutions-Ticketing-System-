import { useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Inbox, Ticket as TicketIcon } from 'lucide-react'
import { errorText } from './data'

export function useQuery<T>(load: () => Promise<T>, dependencies: readonly unknown[] = []) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    setData(undefined)
    setError('')
    load().then(value => { if (active) setData(value) }).catch(reason => { if (active) setError(errorText(reason)) })
    return () => { active = false }
    // The caller supplies the values that define each query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, version])
  return { data, error, reload: () => setVersion(value => value + 1) }
}

export function Brand({ light = false }: { light?: boolean }) {
  return <div className={'brand ' + (light ? 'text-white' : 'text-blue-950')}>
    <span className="brand-mark"><TicketIcon size={23} aria-hidden="true"/></span>
    <span>EXCEED<small>SERVICE OPERATIONS</small></span>
  </div>
}

export function Title({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-title"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions}</header>
}

export function Panel({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return <section className="panel">{(title || actions) && <div className="panel-heading"><h2>{title}</h2>{actions}</div>}{children}</section>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Badge({ value }: { value: string }) {
  return <span className={'badge badge-' + value.toLowerCase().replaceAll(' ', '-')}>{value}</span>
}

export function Empty({ text = 'No records found.' }: { text?: string }) {
  return <div className="empty"><Inbox size={26} aria-hidden="true"/><p>{text}</p></div>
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

export function useAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  async function run(action: () => Promise<void>, success = '') {
    setPending(true)
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(success)
      if (success) window.dispatchEvent(new CustomEvent('exceed:toast',{detail:success}))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setPending(false)
    }
  }
  return { pending, error, message, run }
}

export function ActionFeedback({ action }: { action: ReturnType<typeof useAction> }) {
  return <><ErrorBox message={action.error}/>{action.message && <div className="feedback success" role="status">{action.message}</div>}</>
}
