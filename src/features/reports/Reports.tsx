import { useState } from 'react'
import { CheckCircle2, Clock3, Download, Layers3, Printer, Ticket as TicketIcon } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { TicketAssignees } from '../../components/TicketAssignees'
import { Breakdown, StatCards } from '../../components/Overview'
import { grouped, averageResolution } from '../../lib/metrics'
import { monthKey, dateLabel, resolutionDueLabel } from '../../lib/dates'
import { Distribution, VolumeChart } from '../../components/TicketCharts'
import { assigneeLabel, ticketAssignees, priorityLabel, statusLabel, openTicket, overdue, responseOverdue, type Activity, type Priority, type Ticket } from '../../lib/service-desk'
import { records } from '../../services/workspace'
import { Badge, Empty, Field, Panel, QueryState, Title } from '../../components/ui'
import { useQuery } from '../../lib/async-state'
import { blankFilters, filterTickets, TicketFilters } from '../tickets/TicketFilters'

const reports = {
  summary: 'Ticket Summary', status: 'Ticket Status', category: 'Ticket Category', priority: 'Ticket Priority',
  staff: 'Support Staff Assignment', activity: 'Ticket Activity',
  resolution: 'Resolution Time', overdue: 'Overdue Ticket', monthly: 'Monthly Ticket', annual: 'Annual Ticket',
}
type Report = keyof typeof reports
type Row = { values: (string | number)[]; ticket?: string; priority?: Priority | null }
type ReportData = { headers: string[]; rows: Row[] }

function buildReport(type: Report, tickets: Ticket[], activity: Activity[]): ReportData {
  if (type === 'activity') {
    const ticketMap = new Map(tickets.map(ticket => [ticket.id, ticket.number]))
    return { headers: ['Ticket','Activity','Actor','Details','Date'], rows: activity.flatMap(event => {
      const number = event.ticket_id && ticketMap.get(event.ticket_id)
      return number ? [{ ticket: event.ticket_id!, values: [number, event.action, event.actor_name, event.details, dateLabel(event.created_at)] }] : []
    }) }
  }
  if (type === 'summary' || type === 'overdue' || type === 'resolution') {
    if (type === 'overdue') return {
      headers: ['Ticket','Subject','Status','Assigned staff','Response deadline','Resolution deadline','Overdue target'],
      rows: tickets.filter(ticket => overdue(ticket) || responseOverdue(ticket)).map(ticket => ({
        ticket: ticket.id, values: [ticket.number, ticket.subject, statusLabel(ticket.status), assigneeLabel(ticket),
          dateLabel(ticket.response_due_at), resolutionDueLabel(ticket),
          [responseOverdue(ticket) && 'Response', overdue(ticket) && 'Resolution'].filter(Boolean).join(', ')],
      })),
    }
    if (type === 'resolution') return {
      headers: ['Ticket','Subject','Submitted','Resolved','Elapsed hours'],
      rows: tickets.filter(ticket => ticket.resolved_at).map(ticket => ({ ticket: ticket.id, values: [
        ticket.number, ticket.subject, dateLabel(ticket.created_at), dateLabel(ticket.resolved_at!),
        ((Date.parse(ticket.resolved_at!) - Date.parse(ticket.created_at)) / 3600000).toFixed(2),
      ] })),
    }
    return { headers: ['Ticket','Subject','Status','Priority','Category','Assigned staff','Submitted'], rows: tickets.map(ticket => ({
      ticket: ticket.id, priority: ticket.priority, values: [ticket.number, ticket.subject, statusLabel(ticket.status), priorityLabel(ticket.priority), ticket.category_name,
        assigneeLabel(ticket), dateLabel(ticket.created_at)],
    })) }
  }
  if (type === 'staff') {
    const workload = new Map<string, { name: string; count: number }>()
    for (const ticket of tickets) {
      const owners = new Map(ticketAssignees(ticket).map(person => [person.id, person.name]))
      for (const [id, name] of owners) {
        const row = workload.get(id) ?? { name, count: 0 }
        row.count++
        workload.set(id, row)
      }
    }
    const rows = [...workload.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    return { headers: ['Staff', 'Tickets'], rows: rows.map(row => ({ values: [row.name, row.count] })) }
  }
  const accessors = {
    status: (ticket: Ticket) => statusLabel(ticket.status), priority: (ticket: Ticket) => priorityLabel(ticket.priority),
    category: (ticket: Ticket) => ticket.category_name,
    monthly: (ticket: Ticket) => monthKey(new Date(ticket.created_at)), annual: (ticket: Ticket) => monthKey(new Date(ticket.created_at)).slice(0,4),
  }
  const counts = grouped(tickets, accessors[type])
  if (type === 'monthly' || type === 'annual') counts.sort((a,b) => b.name.localeCompare(a.name))
  return { headers: ['Group','Tickets'], rows: counts.map(row => ({ values: [row.name,row.count] })) }
}

function exportCsv(type: Report, report: ReportData) {
  const quote = (value: string | number) => {
    const text = String(value)
    const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const contents = [report.headers, ...report.rows.map(row => row.values)].map(row => row.map(quote).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF', contents], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'exceed-' + type + '-report.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Reports() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('type') || 'summary'
  const type = Object.hasOwn(reports, requested) ? requested as Report : 'summary'
  const [filters, setFilters] = useState(blankFilters)
  const query = useQuery(async () => {
    const [tickets, activity] = await Promise.all([
      records<Ticket>('tickets', undefined, 'created_at'),
      type === 'activity' ? records<Activity>('activity_logs', undefined, 'created_at') : Promise.resolve([]),
    ])
    return { tickets, activity }
  }, [type], true)
  return <><Title title="Reports & Insights" description="Review performance and export ticket data within your access scope."/>
    <QueryState query={query}>{({ tickets, activity }) => {
      const matching=filterTickets(tickets,filters)
      const report = buildReport(type, matching, activity)
      const ticketsById = new Map(matching.map(ticket => [ticket.id, ticket]))
      return <>
        <div className="print-hidden"><Panel><div className="report-controls">
          <Field label="Report"><select value={type} onChange={event => setParams({ type: event.target.value })}>{Object.entries(reports).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <div className="flex flex-wrap gap-2"><button className="button secondary" onClick={() => window.print()}><Printer size={17}/> Print</button><button className="button primary" onClick={() => exportCsv(type, report)}><Download size={17}/> Export CSV</button></div>
        </div><TicketFilters filters={filters} onChange={setFilters} tickets={tickets}/></Panel></div>
        <div className="mt-5"><StatCards items={[
          {label:'Total Tickets',value:matching.length,note:'Matching the selected filters',icon:TicketIcon},
          {label:'Resolved',value:matching.filter(ticket=>ticket.resolved_at).length,note:'Completed requests',icon:CheckCircle2,tone:'green'},
          {label:'Active',value:matching.filter(openTicket).length,note:'Waiting for resolution',icon:Layers3,tone:'violet'},
          {label:'Average Resolution',value:averageResolution(matching),note:'From submission to resolution',icon:Clock3,tone:'amber'},
        ]}/></div>
        <div className="analytics-grid"><VolumeChart tickets={matching}/><Distribution tickets={matching}/></div>
        <div className="dashboard-grid"><Panel title="Category breakdown"><Breakdown data={grouped(matching,ticket=>ticket.category_name)}/></Panel><Panel title="Priority distribution"><Breakdown data={grouped(matching,ticket=>priorityLabel(ticket.priority))}/></Panel></div>
        <div className="mt-5"><Panel title={reports[type] + ' Report'} actions={<span className="text-sm text-slate-600">{report.rows.length} rows</span>}>
          {report.rows.length ? <div className="table-scroll"><table><thead><tr>{report.headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>
            {report.rows.map((row, i) => {
              const ticket = row.ticket ? ticketsById.get(row.ticket) : undefined
              return <tr key={i}>{row.values.map((value, j) => <td key={j}>
                {row.ticket && j === 0 ? <Link className="text-link" to={'/tickets/' + row.ticket}>{value}</Link>
                  : ticket && report.headers[j] === 'Assigned staff' ? <TicketAssignees ticket={ticket}/>
                  : j === 3 && row.priority !== undefined ? <Badge value={row.priority}/> : value}
              </td>)}</tr>
            })}
          </tbody></table></div> : <Empty text="No records match this report."/>}
        </Panel></div>
      </>
    }}</QueryState>
  </>
}
