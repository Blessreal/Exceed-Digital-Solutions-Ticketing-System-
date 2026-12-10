import { useState } from 'react'
import { statuses, type Ticket } from './data'
import { Panel } from './ui'

export const manilaDay = (date: Date | string) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Manila'}).format(new Date(date))
const cadence = { Daily: [7,1], Weekly: [6,7], Monthly: [6,0] } as const
function buckets(tickets: Ticket[], period: keyof typeof cadence) {
  const [length, step] = cadence[period]
  const anchor = new Date(manilaDay(new Date()) + 'T12:00:00Z')
  const starts = Array.from({ length: length + 1 }, (_,i) => {
    if (!step) return new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth() - length + i + 1,1,12))
    const date = new Date(anchor)
    date.setUTCDate(date.getUTCDate() - (length - i) * step + 1)
    return date
  })
  return starts.slice(0,-1).map((start,i) => {
    const from = manilaDay(start)
    const to = manilaDay(starts[i+1])
    const inBucket = (date: string) => { const day=manilaDay(date); return day>=from && day<to }
    return {
      label: start.toLocaleDateString('en', step ? { month:'short', day:'numeric', timeZone:'UTC' } : { month:'short', timeZone:'UTC' }),
      submitted: tickets.filter(ticket => inBucket(ticket.created_at)).length,
      resolved: tickets.filter(ticket => ticket.resolved_at && inBucket(ticket.resolved_at)).length,
    }
  })
}

export function VolumeChart({ tickets, title = 'Ticket volume analytics' }: { tickets: Ticket[]; title?: string }) {
  const [period,setPeriod] = useState<keyof typeof cadence>('Daily')
  const [point,setPoint] = useState<number | null>(null)
  const values = buckets(tickets,period)
  const max = Math.ceil(Math.max(4,...values.flatMap(value=>[value.submitted,value.resolved]))/4)*4
  const x = (index:number) => 36 + index*530/(values.length-1)
  const y = (value:number) => 154-value/max*130
  const line = (key:'submitted'|'resolved') => values.map((value,index) => (index?'L':'M') + x(index) + ' ' + y(value[key])).join(' ')
  const selection = point === null ? null : values[point]
  return <Panel title={title} actions={<div className="segmented" aria-label="Chart interval">{(Object.keys(cadence) as (keyof typeof cadence)[]).map(value => <button key={value} type="button" aria-pressed={period===value} onClick={()=>{setPeriod(value);setPoint(null)}}>{value}</button>)}</div>}>
    <div className="chart-summary"><div className="chart-legend"><span><i className="chart-submitted"/>Submitted</span><span><i className="chart-resolved"/>Resolved</span></div>
      {selection && <span className="chart-tooltip">{selection.label} · {selection.submitted} submitted · {selection.resolved} resolved</span>}</div>
    <div className="volume-chart">
      <svg viewBox="0 0 600 180" role="img" aria-label={values.map(value=>value.label + ': ' + value.submitted + ' submitted, ' + value.resolved + ' resolved').join('; ')}>
        {[0,1,2,3,4].map(tick => <g key={tick}><line x1="36" x2="566" y1={y(tick*max/4)} y2={y(tick*max/4)} className="chart-gridline"/><text x="24" y={y(tick*max/4)+4} textAnchor="end">{tick*max/4}</text></g>)}
        <path d={line('submitted') + ' L566 154 L36 154 Z'} className="chart-fill"/>
        <path d={line('submitted')} className="chart-line chart-line-submitted"/><path d={line('resolved')} className="chart-line chart-line-resolved"/>
        {values.map((value,index)=><g key={value.label} onMouseEnter={()=>setPoint(index)} onMouseLeave={()=>setPoint(null)}>
          <text x={x(index)} y="172" textAnchor="middle">{value.label}</text>
          <circle cx={x(index)} cy={y(value.submitted)} r={point===index?5:3} className="chart-dot chart-dot-submitted"/>
          <circle cx={x(index)} cy={y(value.resolved)} r={point===index?5:3} className="chart-dot chart-dot-resolved"/>
          <rect x={x(index)-16} y="14" width="32" height="140" fill="transparent"><title>{value.label}: {value.submitted} submitted, {value.resolved} resolved</title></rect>
        </g>)}
      </svg>
    </div>
  </Panel>
}

const colors = ['#4f7cff','#8e9cb8','#8065dc','#e9a23b','#16a36a','#bac3d2']
export function Distribution({ tickets }: { tickets: Ticket[] }) {
  let end = 0
  const rows = statuses.map((status,index) => {
    const count = tickets.filter(ticket=>ticket.status===status).length
    const start = end
    end += count/Math.max(1,tickets.length)*100
    return { status,count,start,end,color:colors[index] }
  })
  const stops = rows.filter(row=>row.count).map(row=>row.color+' '+row.start+'% '+row.end+'%').join(',')
  return <Panel title="Ticket distribution">
    <div className="distribution"><div className="donut-chart" style={stops ? { background: 'conic-gradient('+stops+')' } : undefined}><div><strong>{tickets.length}</strong><small>Total tickets</small></div></div>
      <ul>{rows.map(row=><li key={row.status}><i style={{background:row.color}}/><span>{row.status}</span><strong>{row.count}</strong></li>)}</ul>
    </div>
  </Panel>
}

export function averageResolution(tickets: Ticket[]) {
  const resolved = tickets.filter(ticket=>ticket.resolved_at)
  return resolved.length ? (resolved.reduce((sum,ticket)=>sum + Date.parse(ticket.resolved_at!) - Date.parse(ticket.created_at),0)/resolved.length/3600000).toFixed(1)+' h' : '—'
}
