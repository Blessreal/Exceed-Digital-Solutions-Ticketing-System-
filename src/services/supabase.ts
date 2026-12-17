import { createClient } from '@supabase/supabase-js'

const env = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env
const url = env.VITE_SUPABASE_URL?.trim()
const key = env.VITE_SUPABASE_ANON_KEY?.trim() || env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const hostedWorkspace = Boolean(url || key)
const persistenceKey = 'exceed.supabase.remember'
let configured: ReturnType<typeof configure> | undefined
const authOptions = {
  auth: {
    storage: {
      getItem: (name: string) => sessionStorage.getItem(name) ?? localStorage.getItem(name),
      setItem: (name: string, value: string) => {
        const remember = sessionStorage.getItem(persistenceKey) !== 'false'
        const target = remember ? localStorage : sessionStorage
        const other = remember ? sessionStorage : localStorage
        target.setItem(name, value)
        other.removeItem(name)
      },
      removeItem: (name: string) => { sessionStorage.removeItem(name); localStorage.removeItem(name) },
    },
  },
}

function configure(projectUrl: string, browserKey: string) {
  return createClient(projectUrl, browserKey, {
    auth: { ...authOptions.auth, storageKey: 'exceed.supabase.auth.' + new URL(projectUrl).host },
  })
}

export function setHostedPersistence(remember: boolean) {
  sessionStorage.setItem(persistenceKey, String(remember))
}

export function supabaseClient() {
  if (!url || !key) throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to use the hosted workspace.')
  try {
    return configured ??= configure(url, key)
  } catch {
    throw new Error('Check the Supabase URL and browser key configuration.')
  }
}

export function unwrap<R extends { data: unknown; error: { message: string } | null }>(result: R): R['data']
export function unwrap(result: { error: { message: string } | null }): void
export function unwrap(result: { data?: unknown; error: { message: string } | null }) {
  if (result.error) throw new Error(result.error.message)
  return result.data
}
