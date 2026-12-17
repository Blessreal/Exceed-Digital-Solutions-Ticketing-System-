import type { TeamGroup } from '../lib/spaces'
import { type Activity, type Department, type Notification, type Profile, type Settings, type Ticket } from '../lib/service-desk'

const initialAdmin = { email: 'admin@exceed.example', password: 'Exceed!Admin2026', role: 'admin' } as const
const initialStaff = { email: 'staff@exceed.example', password: 'Exceed!Staff2026', role: 'staff' } as const

export type Account = Profile & { password:string }
export type NotificationRecord = Notification & { recipient_id:string }
export type ActivityRecord = Activity & { internal?:boolean }
export type TicketRecord = { id:string; ticket_id:string; created_at:string; [key:string]:unknown }
export type Attachment = TicketRecord & { object_path:string; filename:string; uploaded_by?: string; review_history_id?: string }
export type MockData = {
  purgeAttachmentPaths?: string[]
  dismissedDeadlineIds?: string[]
  staffSamplesAdded?: true
  ticketIntegrityMigrated?: true
  teamGroups?: TeamGroup[]
  profiles:Account[]; departments:Department[]; ticket_categories:Department[]; tickets:Ticket[];
  notifications:NotificationRecord[]; activity_logs:ActivityRecord[]; ticket_status_history:TicketRecord[];
  ticket_assignments:TicketRecord[]; ticket_resolutions:TicketRecord[]; ticket_comments:TicketRecord[];
  ticket_attachments:Attachment[]; system_settings:Settings & { id:true }; sequence:number
}

export function seedWorkspace():MockData {
  const createdAt = new Date().toISOString()
  const departments = [{id:'it',name:'Information Technology',active:true},{id:'operations',name:'Operations',active:true},{id:'finance',name:'Finance',active:true}]
  const ticket_categories = [{id:'network',name:'Network and VPN',active:true},{id:'equipment',name:'Equipment',active:true},{id:'access',name:'Account access',active:true},{id:'software',name:'Software',active:true}]
  return {
    profiles: [{
      id: 'admin', ...initialAdmin, full_name: 'Avery Santos', department_id: 'it',
      active: true, created_at: createdAt,
    }, {
      id: 'staff', ...initialStaff, full_name: 'Taylor Cruz', department_id: 'it',
      active: true, created_at: createdAt,
    }],
    departments,
    ticket_categories,
    teamGroups: [],
    tickets: [],
    notifications: [],
    activity_logs: [],
    ticket_status_history: [],
    ticket_assignments: [],
    ticket_resolutions: [],
    ticket_comments: [],
    ticket_attachments: [],
    system_settings: { id: true, allow_reopen: false, response_hours: 24, resolution_hours: 72, smart_assignment: true },
    sequence: 0,
  }
}
