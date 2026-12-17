import { useEffect, useState } from 'react'
import { observeWorkspace, ticketChangedEvent } from '../services/workspace'
import { errorText } from './errors'

export function useQuery<T>(load: () => Promise<T>, dependencies: readonly unknown[] = [], refreshOnTicketChange = false) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let request = 0
    const refresh = () => {
      const current = ++request
      setError('')
      Promise.resolve().then(load).then(value => {
        if (current === request) setData(value)
      }).catch(reason => {
        if (current === request) setError(errorText(reason))
      })
    }
    setData(undefined)
    refresh()
    const stopObserving = refreshOnTicketChange ? observeWorkspace(refresh) : undefined
    if (refreshOnTicketChange) window.addEventListener(ticketChangedEvent, refresh)
    return () => {
      request++
      stopObserving?.()
      if (refreshOnTicketChange) window.removeEventListener(ticketChangedEvent, refresh)
    }
    // The caller supplies the values that define each query.
  }, [...dependencies, version, refreshOnTicketChange])
  return { data, error, setData, reload: () => setVersion(value => value + 1) }
}

export function useAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  async function run(action: () => Promise<void>, success = '') {
    setPending(true)
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(success)
      if (success) window.dispatchEvent(new CustomEvent('exceed:toast',{detail:success}))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setPending(false)
    }
  }
  return { pending, error, message, run }
}
