import { useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { grouped, monthKey } from './dashboard'
import { dateLabel, overdue, records, responseOverdue, type Activity, type Ticket } from './data'
import { Empty, Field, Panel, QueryState, Title, useQuery } from './ui'
import { blankFilters, filterTickets, TicketFilters } from './tickets'

const reports = {
  summary: 'Ticket Summary', status: 'Ticket Status', category: 'Ticket Category', priority: 'Ticket Priority',
  staff: 'Support Staff Assignment', department: 'Department Ticket', activity: 'Ticket Activity',
  resolution: 'Resolution Time', overdue: 'Overdue Ticket', monthly: 'Monthly Ticket', annual: 'Annual Ticket',
}
type Report = keyof typeof reports
type Row = { values: (string | number)[]; ticket?: string }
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
        ticket: ticket.id, values: [ticket.number, ticket.subject, ticket.status, ticket.assignee_name ?? 'Unassigned',
          dateLabel(ticket.response_due_at), dateLabel(ticket.resolution_due_at),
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
    return { headers: ['Ticket','Subject','Status','Priority','Category','Department','Assigned staff','Submitted'], rows: tickets.map(ticket => ({
      ticket: ticket.id, values: [ticket.number, ticket.subject, ticket.status, ticket.priority, ticket.category_name,
        ticket.department_name, ticket.assignee_name ?? 'Unassigned', dateLabel(ticket.created_at)],
    })) }
  }
  const accessors = {
    status: (ticket: Ticket) => ticket.status, priority: (ticket: Ticket) => ticket.priority,
    category: (ticket: Ticket) => ticket.category_name, department: (ticket: Ticket) => ticket.department_name,
    staff: (ticket: Ticket) => ticket.assignee_name ?? 'Unassigned',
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
  }, [type])
  return <><Title title="Reports" description="Review, export, and print ticket data within your access scope."/>
    <QueryState query={query}>{({ tickets, activity }) => {
      const report = buildReport(type, filterTickets(tickets, filters), activity)
      return <>
        <div className="print-hidden"><Panel><div className="report-controls">
          <Field label="Report"><select value={type} onChange={event => setParams({ type: event.target.value })}>{Object.entries(reports).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <div className="flex flex-wrap gap-2"><button className="button secondary" onClick={() => window.print()}><Printer size={17}/> Print</button><button className="button primary" onClick={() => exportCsv(type, report)}><Download size={17}/> Export CSV</button></div>
        </div><TicketFilters filters={filters} onChange={setFilters} tickets={tickets}/></Panel></div>
        <div className="mt-5"><Panel title={reports[type] + ' Report'} actions={<span className="text-sm text-slate-600">{report.rows.length} rows</span>}>
          {report.rows.length ? <div className="table-scroll"><table><thead><tr>{report.headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>
            {report.rows.map((row, i) => <tr key={i}>{row.values.map((value,j) => <td key={j}>{row.ticket && j === 0 ? <Link className="text-link" to={'/tickets/' + row.ticket}>{value}</Link> : value}</td>)}</tr>)}
          </tbody></table></div> : <Empty text="No records match this report."/>}
        </Panel></div>
      </>
    }}</QueryState>
  </>
}
