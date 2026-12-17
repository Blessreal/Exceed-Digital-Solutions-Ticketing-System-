import { ticketFiles as browser } from '../mock/ticket-files'
import { hostedWorkspace, supabaseClient, unwrap } from './supabase'

const bucket = () => supabaseClient().storage.from('ticket-attachments')

export const ticketFiles = {
  async upload(path: string, file: File) {
    if (!hostedWorkspace) return browser.upload(path, file)
    unwrap(await bucket().upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' }))
  },
  async remove(path: string) {
    if (!hostedWorkspace) return browser.remove(path)
    await this.removeBatch([path])
  },
  async removeBatch(paths: readonly string[]) {
    if (!hostedWorkspace) return browser.removeBatch(paths)
    if (paths.length) unwrap(await bucket().remove([...paths]))
  },
  async download(path: string) {
    if (!hostedWorkspace) return browser.download(path)
    const file = unwrap(await bucket().download(path))
    if (!file) throw new Error('Attachment unavailable.')
    return file
  },
}
