import * as browser from '../mock/spaces'
import { ticketChangedEvent } from '../mock/store'
import { hostedRpc } from './hosted-workspace'
import { hostedWorkspace } from './supabase'

async function mutate<T>(command: string, args: Record<string, unknown>) {
  const value = await hostedRpc<T>('workspace_space_mutation',{ command,args })
  window.dispatchEvent(new Event(ticketChangedEvent))
  return value
}

export const saveSpace: typeof browser.saveSpace = async input => {
  if (!hostedWorkspace) return browser.saveSpace(input)
  const id = await hostedRpc<string>('workspace_save_space',{
    target:input.id ?? null, title:input.name, summary:input.description, mark:input.icon, shade:input.color,
    private_space:input.isPrivate, access_level:input.permission, members:input.memberIds,
  })
  window.dispatchEvent(new Event(ticketChangedEvent))
  return { ...input,id }
}

export const spaceAction: typeof browser.spaceAction = (id,action) =>
  hostedWorkspace ? mutate(action,{ id }) : browser.spaceAction(id,action)
export const saveSpaceItem: typeof browser.saveSpaceItem = input =>
  hostedWorkspace ? mutate('save_item',input) : browser.saveSpaceItem(input)
export const deleteSpaceItem: typeof browser.deleteSpaceItem = (spaceId,kind,id) =>
  hostedWorkspace ? mutate('delete_item',{ spaceId,kind,id }) : browser.deleteSpaceItem(spaceId,kind,id)
export const moveSpaceTicket: typeof browser.moveSpaceTicket = async (spaceId,ticketId,listId) => {
  if (!hostedWorkspace) return browser.moveSpaceTicket(spaceId,ticketId,listId)
  await hostedRpc('workspace_move_ticket',{ target:ticketId,destination:listId })
  window.dispatchEvent(new Event(ticketChangedEvent))
}
export const publicSpaceComments: typeof browser.publicSpaceComments = id =>
  hostedWorkspace ? hostedRpc('workspace_space_comments',{ target:id }) : browser.publicSpaceComments(id)
