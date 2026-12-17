import { activeTicketScope, canReadTicket, ticketSpace } from './space-model'
import { requireAccount } from './auth'
import { readWorkspace } from './store'
import { isReviewAttachment, reviewAttachmentHelp } from '../lib/review-attachments'
import { allowedTransitions } from '../lib/service-desk'
import { permissionFor } from '../lib/spaces'

export type ReviewUpload = { path: string; name: string }

async function access<T>(mode:IDBTransactionMode, operation:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('exceed.mock.attachments',1)
    request.onupgradeneeded=()=>{
      if (mode === 'readonly') request.transaction?.abort()
      else request.result.createObjectStore('files')
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
  try {
    return await new Promise<T>((resolve,reject)=>{
      const transaction=db.transaction('files',mode)
      const request=operation(transaction.objectStore('files'))
      transaction.oncomplete=()=>resolve(request.result)
      transaction.onabort=()=>reject(transaction.error??new Error('The file could not be saved.'))
      transaction.onerror=()=>reject(transaction.error)
    })
  } finally { db.close() }
}
export const ticketFiles = {
  async withReviewUploads(ticketId: string, files: readonly File[], commit: (uploads: ReviewUpload[]) => Promise<void>) {
    const actor = requireAccount()
    const db = readWorkspace()
    const ticket = db.tickets.find(item => item.id === ticketId)
    const space = ticket && ticketSpace(db, ticket)
    const candidate = ticket && { ...ticket, space_permission: space && permissionFor(space) }
    if (actor.role !== 'staff' || !ticket || !candidate || !activeTicketScope(db, ticket) ||
        !canReadTicket(db, actor, ticket) || !allowedTransitions(candidate, actor.role).includes('In Progress')) {
      throw new Error('This ticket is unavailable for review submission.')
    }
    if (files.some(file => !(file instanceof File) || !isReviewAttachment(file))) {
      throw new Error('Choose supported review attachments. ' + reviewAttachmentHelp)
    }
    const uploads = files.map(file => ({ path: actor.id + '/' + crypto.randomUUID(), name: file.name }))
    if (uploads.length) {
      await access('readwrite', store => {
        uploads.slice(0, -1).forEach(({ path }, index) => store.add(files[index], path))
        const last = uploads.length - 1
        return store.add(files[last], uploads[last].path)
      })
    }
    try {
      await commit(uploads)
    } catch (error) {
      const linked = new Set(readWorkspace().ticket_attachments.map(file => file.object_path))
      const unlinked = uploads.filter(file => !linked.has(file.path))
      if (unlinked.length) {
        try {
          await access('readwrite', store => {
            for (const { path } of unlinked.slice(0, -1)) store.delete(path)
            return store.delete(unlinked[unlinked.length - 1].path)
          })
        } catch {
          throw new Error('Review submission failed and some staged attachment files could not be removed.', { cause: error })
        }
      }
      throw error
    }
  },
  async removeBatch(paths: readonly string[]) {
    if (!paths.length) return
    if (requireAccount().role !== 'admin') throw new Error('Administrator access is required.')
    await access('readwrite', store => {
      for (const path of paths.slice(0, -1)) store.delete(path)
      return store.delete(paths[paths.length - 1])
    })
  },
  async upload(path:string,file:File) {
    const actor=requireAccount()
    if(actor.role!=='admin'||!path.startsWith(actor.id+'/')) throw new Error('Attachment upload is restricted to administrators.')
    if(file.size>10*1024*1024||!['application/pdf','image/png','image/jpeg','text/plain'].includes(file.type)) throw new Error('Use a PDF, PNG, JPEG, or text file up to 10 MB.')
    await access('readwrite',store=>store.add(file,path))
  },
  async remove(path:string) {
    if (requireAccount().role!=='admin') throw new Error('Administrator access is required.')
    await access('readwrite',store=>store.delete(path))
  },
  async download(path:string) {
    const actor=requireAccount()
    const data=readWorkspace()
    const entry=data.ticket_attachments.find(file=>file.object_path===path)
    if(!entry||!data.tickets.some(ticket=>ticket.id===entry.ticket_id&&canReadTicket(data, actor, ticket))) throw new Error('Attachment unavailable.')
    const file=await access<Blob|undefined>('readonly',store=>store.get(path))
    if(!file) throw new Error('This attachment is missing from browser storage.')
    return file
  },
}
