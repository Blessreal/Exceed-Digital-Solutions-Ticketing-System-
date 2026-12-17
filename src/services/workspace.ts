import type { DirectoryArchiveEntry, DirectoryKind, Priority, Role, Staff, Status, TicketKind } from '../lib/service-desk'
import * as browser from '../mock/workspace'
import { observeWorkspace as observeBrowser, ticketChangedEvent } from '../mock/store'
import { hostedCommand, hostedRecords, hostedRoutingOptions, hostedSingle, hostedSpaceQueues, hostedSubmitForReview } from './hosted-workspace'
import { hostedWorkspace } from './supabase'

export { ticketChangedEvent }
export const records: typeof browser.records = hostedWorkspace ? hostedRecords : browser.records
export const single: typeof browser.single = hostedWorkspace ? hostedSingle : browser.single
export const spaceQueues = hostedWorkspace ? hostedSpaceQueues : browser.spaceQueues
export const ticketRoutingOptions = hostedWorkspace ? hostedRoutingOptions : browser.ticketRoutingOptions
const observers = new Set<() => void>()
let refreshTimer: number | undefined

export function observeWorkspace(listener: () => void) {
  if (!hostedWorkspace) return observeBrowser(listener)
  observers.add(listener)
  refreshTimer ??= window.setInterval(() => {
    if (document.visibilityState === 'visible') observers.forEach(refresh => refresh())
  }, 15_000)
  return () => {
    observers.delete(listener)
    if (!observers.size) {
      window.clearInterval(refreshTimer)
      refreshTimer = undefined
    }
  }
}

export async function submitForReview(ticketId: string, remarks: string, files: readonly File[]) {
  if (!hostedWorkspace) return browser.submitForReview(ticketId,remarks,files)
  await hostedSubmitForReview(ticketId,remarks,files)
  window.dispatchEvent(new Event(ticketChangedEvent))
}

type Input = FormDataEntryValue | null | undefined
type TicketRef = { p_ticket: string }
type TicketFields = { p_subject: Input; p_description: Input; p_category: Input; p_priority: Priority; p_space: string; p_assignees: string[] }
type DirectoryFields = { p_id?: string | null; p_name: Input; p_active: boolean }
type ArchiveFields = { p_id: string; p_reason: string }

type Commands = {
  purge_archive_and_activity: [undefined, void]
  submit_ticket: [TicketFields & {
    p_kind: TicketKind; p_status: Input; p_list?: string; p_due: Input; p_due_time: Input
    p_tags: string[]; p_attachments: { path: string; name: string }[]
  }, string]
  edit_ticket: [TicketFields & TicketRef & { p_resolution_due?: Input }, void]
  update_ticket_priority: [TicketRef & { p_priority: Priority }, void]
  archive_ticket: [TicketRef, void]
  restore_ticket: [TicketRef, void]
  delete_ticket: [TicketRef, void]
  change_ticket_status: [TicketRef & {
    p_status: Status; p_team_group?: string | null
    p_remarks?: Input; p_resolution?: Input; p_actions?: Input
  }, void]
  add_ticket_comment: [TicketRef & { p_body: Input; p_space_view?: boolean; p_internal?: boolean }, void]
  read_notifications: [{ p_id?: string }, void]
  staff_workload: [undefined, Staff[]]
  manage_department: [DirectoryFields, void]
  manage_category: [DirectoryFields, void]
  manage_profile: [DirectoryFields & { p_email: Input; p_role: Role; p_department?: Input; p_password: Input }, string]
  delete_profile: [ArchiveFields, void]
  delete_department: [ArchiveFields, void]
  delete_category: [ArchiveFields, void]
  list_directory_archive: [undefined, DirectoryArchiveEntry[]]
  restore_directory_record: [{ p_id: string; p_kind: DirectoryKind }, void]
  manage_settings: [{ p_response: number; p_resolution: number; p_smart: boolean }, void]
}

export async function rpc<K extends keyof Commands>(
  name: K,
  ...[args]: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
): Promise<Commands[K][1]> {
  if (!hostedWorkspace) return browser.rpc<Commands[K][1]>(name, args)
  const result = await hostedCommand<Commands[K][1]>(name,args)
  if (name !== 'staff_workload' && name !== 'list_directory_archive') window.dispatchEvent(new Event(ticketChangedEvent))
  return result
}
