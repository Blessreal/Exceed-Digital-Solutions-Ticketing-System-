import { useLayoutEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { AuthScreen, profileFor, useSession } from '../features/auth/AuthScreen'
import { Brand, ErrorBox, QueryState } from '../components/ui'
import { applyTheme, savedTheme } from '../components/ThemeToggle'
import { useQuery } from '../lib/async-state'
import { updateAccountName } from '../services/auth'
import { ticketChangedEvent } from '../services/workspace'
import { Shell, SignOut } from './Shell'

export function App() {
  const session = useSession()
  if (session === undefined) return <div className="account-block" role="status">Loading session…</div>
  return <Routes>
    <Route path="/login" element={<AuthScreen key="login" mode="login" session={session ?? null}/>}/>
    <Route path="/forgot-password" element={<AuthScreen key="forgot" mode="forgot" session={session ?? null}/>}/>
    <Route path="/reset-password" element={<AuthScreen key="reset" mode="reset" session={session ?? null}/>}/>
    <Route path="/*" element={session ? <Protected key={session.user.id} id={session.user.id}/> : <Navigate to="/login" replace/>}/>
  </Routes>
}

function Protected({ id }: { id: string }) {
  useLayoutEffect(() => {
    applyTheme(savedTheme())
    return () => applyTheme('light')
  }, [])
  const query = useQuery(() => profileFor(id), [id], true)
  if (query.error) return <div className="account-block">
    <Brand/><h1>Couldn’t load your account</h1><ErrorBox message={query.error}/>
    <div className="flex flex-wrap gap-2"><button className="button secondary" onClick={query.reload}>Try again</button><SignOut/></div>
  </div>
  async function saveName(name: string) {
    await updateAccountName(name)
    const savedProfile = await profileFor(id)
    if (savedProfile.full_name !== name) {
      throw new Error('The workspace profile did not receive the new name. Verify that the account name migration is applied, then try again.')
    }
    window.dispatchEvent(new Event(ticketChangedEvent))
    query.setData(savedProfile)
    return savedProfile.full_name
  }
  return <QueryState query={query}>{profile => profile.active ? <Shell profile={profile} saveName={saveName}/> : <div className="account-block">
    <Brand/><ShieldCheck size={34}/><h1>Account inactive</h1><p>Contact an administrator to activate your account.</p><SignOut/>
  </div>}</QueryState>
}
