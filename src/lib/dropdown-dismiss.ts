import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react'

export function useDropdownDismiss<T extends HTMLElement>(close: (container: T) => void, open?: boolean) {
  const ref = useRef<T>(null)
  const timer = useRef<number | undefined>(undefined)

  function cancel() {
    window.clearTimeout(timer.current)
  }

  useEffect(() => {
    if (!open) return
    const outside = (event: globalThis.PointerEvent) => {
      const container = ref.current
      if (container && event.target instanceof Node && !container.contains(event.target)) close(container)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open, close])

  useEffect(() => () => window.clearTimeout(timer.current), [open])

  return {
    ref,
    onPointerEnter: cancel,
    onPointerDownCapture: cancel,
    onKeyDownCapture: cancel,
    onKeyDown(event: KeyboardEvent<T>) {
      if (event.key !== 'Escape' || !open) return
      const container = event.currentTarget
      event.preventDefault()
      event.stopPropagation()
      close(container)
      container.querySelector<HTMLElement>('button[aria-expanded="true"]')?.focus()
    },
    onPointerLeave(event: PointerEvent<T>) {
      if (event.pointerType !== 'mouse' || open === false) return
      cancel()
      const container = event.currentTarget
      timer.current = window.setTimeout(() => {
        const focused = document.activeElement
        if (focused?.matches(':focus-visible, input[type="search"], input[type="text"], textarea, select') && container.contains(focused)) return
        close(container)
      }, 125)
    },
  }
}

export function useDetailsMenu() {
  const [open, setOpen] = useState(false)
  return {
    ...useDropdownDismiss<HTMLDetailsElement>(menu => { menu.open = false }, open),
    onToggle(event: SyntheticEvent<HTMLDetailsElement>) { setOpen(event.currentTarget.open) },
    onBlur(event: FocusEvent<HTMLDetailsElement>) {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    },
    onKeyDown(event: KeyboardEvent<HTMLDetailsElement>) {
      if (event.key !== 'Escape' || !event.currentTarget.open) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus()
    },
  }
}
