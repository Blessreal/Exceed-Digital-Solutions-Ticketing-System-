import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, close, children, className = '', pending = false, initialFocus }: { title: string; close: () => void; children: ReactNode; className?: string; pending?: boolean; initialFocus?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
    dialog.showModal()
    initialFocus?.current?.focus()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [initialFocus])
  return <dialog className={'app-dialog ' + className} ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); if (!pending) close() }} onClick={event => {
    if (!pending && event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
    }
  }}>
    <div className="dialog-heading"><h2>{title}</h2><button className="button secondary icon-button" aria-label="Close dialog" onClick={close} disabled={pending}><X size={17}/></button></div>
    {children}
  </dialog>
}
