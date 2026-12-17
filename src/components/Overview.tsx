import { useState } from 'react'
import { Activity as ActivityIcon, Ticket as TicketIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { dateLabel } from '../lib/dates'
import { type Activity } from '../lib/service-desk'
import { Empty } from './ui'

export function Breakdown({ data }: { data: { name: string; count: number }[] }) {
  const max = Math.max(1, ...data.map(row => row.count))
  return data.length ? <div className="breakdown">{data.map(row => <div key={row.name}>
    <div><span>{row.name}</span><strong>{row.count}</strong></div>
    <progress value={row.count} max={max} aria-label={row.name}/>
  </div>)}</div> : <Empty/>
}

export function ActivityRows({ rows }: { rows: Activity[] }) {
  return rows.length ? <ol className="activity-list">{rows.map(row => <li key={row.id}>
    <span className="row-icon"><ActivityIcon size={15}/></span><div className="min-w-0">
      {row.ticket_id ? <Link className="text-link font-semibold" to={'/tickets/' + row.ticket_id}>{row.action}</Link> : <strong>{row.action}</strong>}
      <p>{row.actor_name}{row.details && ' · ' + row.details}</p><small>{dateLabel(row.created_at)}</small>
    </div>
  </li>)}</ol> : <Empty text="No recent activity."/>
}

export function Avatar({ name, photo, mini = false }: { name: string; photo?: string; mini?: boolean }) {
  const [failedPhoto, setFailedPhoto] = useState<string>()
  const initials = name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()
  return <span className={mini ? 'avatar avatar-mini' : 'avatar'} aria-hidden="true">
    {photo && failedPhoto !== photo ? <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)}/> : initials || '?'}
  </span>
}

export function StatCards({ items, className }: { items: { label: string; value: string | number; note: string; icon: typeof TicketIcon; tone?: string }[]; className?: string }) {
  return <div className={['metrics', 'command-metrics', className].filter(Boolean).join(' ')} style={{ '--metric-count': items.length } as React.CSSProperties}>
    {items.map(({ label,value,note,icon: Icon,tone='blue' })=><article className="metric panel" key={label}>
      <div className="metric-top"><span>{label}</span><span className={'metric-icon tone-'+tone}><Icon size={17}/></span></div>
      <strong>{value}</strong><small>{note}</small>
    </article>)}
  </div>
}
