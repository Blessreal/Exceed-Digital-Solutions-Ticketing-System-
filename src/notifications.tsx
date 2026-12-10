import { useEffect } from 'react'
import { ArrowRightLeft, Bell, Check, CheckCheck, CircleAlert, CircleCheck, Ticket } from 'lucide-react'
import { Link } from 'react-router-dom'
import { dateLabel, records, rpc, type Notification } from './data'
import { manilaDay } from './analytics'
import { ActionFeedback, Empty, Panel, QueryState, Title, useAction, useQuery } from './ui'

export function useNotifications(userId: string, enabled = true) {
  const query = useQuery(() => enabled ? records<Notification>('notifications', undefined, 'created_at') : Promise.resolve([]), [userId, enabled])
  const { reload } = query
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') reload() }, 60000)
    return () => clearInterval(timer)
    // The reload function uses a functional state update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, enabled])
  return query
}

export function NotificationItems({ items, reload, compact = false }: { items: Notification[]; reload: () => void; compact?: boolean }) {
  const action = useAction()
  function mark(id?: string) {
    void action.run(async () => {
      await rpc('read_notifications', id ? { p_id: id } : {})
      reload()
    })
  }
  const today=manilaDay(new Date())
  const yesterday=manilaDay(new Date(Date.now()-86400000))
  const groups = new Map<string,Notification[]>()
  for (const item of compact?items.slice(0,5):items) {
    const day=manilaDay(item.created_at)
    const label=day===today?'Today':day===yesterday?'Yesterday':'Earlier'
    groups.set(label,[...(groups.get(label)??[]),item])
  }
  return <>
    <div className="notification-toolbar"><span>{items.filter(item => !item.read_at).length} unread</span><button className="button secondary" disabled={action.pending || !items.some(item => !item.read_at)} onClick={() => mark()}><CheckCheck size={16}/> Mark all as read</button></div>
    <div className="px-4"><ActionFeedback action={action}/></div>
    {items.length ? <div className="notification-groups">{[...groups].map(([label,group])=><section className="notification-group" key={label}><h3>{label}</h3><ol className="notification-list">{group.map(item => {
      const title=item.title.toLowerCase()
      const Icon=title.includes('overdue')?CircleAlert:title.includes('assigned')?ArrowRightLeft:title.includes('resolved')?CircleCheck:title.includes('submitted')?Ticket:Bell
      return <li key={item.id} className={item.read_at ? '' : 'unread'}>
      <span className="row-icon"><Icon size={16}/></span>
      <div className="min-w-0 flex-1"><Link className="text-link font-semibold" to={'/tickets/' + item.ticket_id}>{item.title}</Link>{!item.read_at&&<span className="unread-marker" aria-label="Unread"/>}<p>{item.message}</p><small>{dateLabel(item.created_at)}</small></div>
      {!item.read_at && <button disabled={action.pending} className="button secondary icon-button" aria-label={'Mark ' + item.title + ' as read'} onClick={() => mark(item.id)}><Check size={16}/></button>}
    </li>})}</ol></section>)}</div> : <Empty text="You’re all caught up."/>}
  </>
}

export function Notifications({ query }: { query: ReturnType<typeof useNotifications> }) {
  return <><Title title="Notifications" description="Updates on your tickets and assignments."/><Panel>
    <QueryState query={query}>{items => <NotificationItems items={items} reload={query.reload}/>}</QueryState>
  </Panel></>
}
