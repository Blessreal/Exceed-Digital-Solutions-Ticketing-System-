import { useEffect } from 'react'
import { Bell, Check, CheckCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { dateLabel, records, rpc, type Notification } from './data'
import { ActionFeedback, Empty, Panel, QueryState, Title, useAction, useQuery } from './ui'

export function useNotifications(userId: string) {
  const query = useQuery(() => records<Notification>('notifications', undefined, 'created_at'), [userId])
  const { reload } = query
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') reload() }, 60000)
    return () => clearInterval(timer)
    // The reload function uses a functional state update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])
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
  return <>
    <div className="notification-toolbar"><span>{items.filter(item => !item.read_at).length} unread</span><button className="button secondary" disabled={action.pending || !items.some(item => !item.read_at)} onClick={() => mark()}><CheckCheck size={16}/> Mark all as read</button></div>
    <div className="px-4"><ActionFeedback action={action}/></div>
    {items.length ? <ol className="notification-list">{(compact ? items.slice(0,5) : items).map(item => <li key={item.id} className={item.read_at ? '' : 'unread'}>
      <span className="row-icon"><Bell size={16}/></span>
      <div className="min-w-0 flex-1"><Link className="text-link font-semibold" to={'/tickets/' + item.ticket_id}>{item.title}</Link><p>{item.message}</p><small>{dateLabel(item.created_at)}</small></div>
      {!item.read_at && <button disabled={action.pending} className="button secondary icon-button" aria-label={'Mark ' + item.title + ' as read'} onClick={() => mark(item.id)}><Check size={16}/></button>}
    </li>)}</ol> : <Empty text="You’re all caught up."/>}
  </>
}

export function Notifications({ query }: { query: ReturnType<typeof useNotifications> }) {
  return <><Title title="Notifications" description="Updates on your tickets and assignments."/><Panel>
    <QueryState query={query}>{items => <NotificationItems items={items} reload={query.reload}/>}</QueryState>
  </Panel></>
}
