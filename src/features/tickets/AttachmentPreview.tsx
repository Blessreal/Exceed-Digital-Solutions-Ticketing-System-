import { useEffect, useId, useState } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { ErrorBox } from '../../components/ui'

const textLimit = 64 * 1024

const previewableTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'])

export function PreviewContent({ file, filename, embeddedPdf = false }: { file: Blob; filename: string; embeddedPdf?: boolean }) {
  const [preview, setPreview] = useState('')
  const [error, setError] = useState(false)
  const isText = file.type === 'text/plain'
  const supported = previewableTypes.has(file.type)

  useEffect(() => {
    if (!supported) return
    if (isText) {
      let active = true
      file.slice(0, textLimit).text().then(text => {
        if (active) setPreview(text)
      }).catch(() => { if (active) setError(true) })
      return () => { active = false }
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file, isText, supported])

  if (!supported) return <p className="muted">Preview is unavailable for this file type. Download the attachment to open it.</p>
  if (error) return <ErrorBox message="This attachment could not be previewed."/>
  if (isText) return <>
    <pre className="attachment-text" tabIndex={0}>{preview}</pre>
    {file.size > textLimit && <p className="muted">Showing the first 64 KB.</p>}
  </>
  if (!preview) return null
  if (file.type === 'application/pdf') return embeddedPdf
    ? <iframe className="attachment-pdf" src={preview} title={'Preview of ' + filename}/>
    : <a className="text-link" href={preview} target="_blank" rel="noopener noreferrer">Open PDF preview in a new tab</a>
  return <img className="attachment-image" src={preview} alt={'Preview of ' + filename} onError={() => setError(true)}/>
}

export function AttachmentPreview({ file, remove }: { file: File; remove: () => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const Icon = open ? EyeOff : Eye

  return <div className="task-attachment">
    <div className="file-preview">
      <span><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB</small></span>
      <div className="flex gap-2">
        <button className="button secondary icon-button" type="button" aria-label={(open ? 'Hide preview for ' : 'Preview ') + file.name}
          aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><Icon size={17} aria-hidden="true"/></button>
        <button className="button secondary icon-button" type="button" aria-label={'Remove attachment ' + file.name} onClick={remove}><X size={17} aria-hidden="true"/></button>
      </div>
    </div>
    <div id={id} hidden={!open} className="attachment-content">
      {open && <PreviewContent file={file} filename={file.name}/>}
    </div>
  </div>
}
