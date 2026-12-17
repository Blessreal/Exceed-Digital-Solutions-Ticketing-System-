const reviewTypes = new Map([
  ['pdf', ['application/pdf']],
  ['png', ['image/png']],
  ['jpg', ['image/jpeg']],
  ['jpeg', ['image/jpeg']],
  ['webp', ['image/webp']],
  ['txt', ['text/plain']],
  ['csv', ['text/csv', 'application/vnd.ms-excel', 'text/plain']],
  ['docx', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']],
  ['xlsx', ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']],
  ['odt', ['application/vnd.oasis.opendocument.text']],
  ['ods', ['application/vnd.oasis.opendocument.spreadsheet']],
])

export const reviewAttachmentAccept = [...reviewTypes.keys()].map(extension => '.' + extension).join(',')
export const reviewAttachmentHelp = 'PDF, PNG, JPG, WebP, TXT, CSV, DOCX, XLSX, ODT, or ODS. Up to 10 MB per file.'

export function isReviewAttachment(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const types = reviewTypes.get(extension)
  return file.name.trim().length > 0 && file.name.length <= 255 && file.size <= 10 * 1024 * 1024
    && !!types && (!file.type || file.type === 'application/octet-stream' || types.includes(file.type))
}
