import { hasSavedWorkspace, readWorkspace, writeWorkspace } from './store'
import { type Account } from './data'

const key='exceed.mock.session'
const changed='exceed:mock-session'
export type Session = { user:{ id:string } }

export const normalizeEmail = (email: string) => email.trim().toLowerCase()
const canSignIn = (account: Account) => account.active && !account.archive &&
  (account.role === 'admin' || account.role === 'staff')

export function currentAccount():Account|undefined {
  const id=sessionStorage.getItem(key)??localStorage.getItem(key)
  return id?readWorkspace().profiles.find(account=>account.id===id&&canSignIn(account)):undefined
}

export function requireAccount() {
  const account=currentAccount()
  if (!account) throw new Error('Please sign in with an active account.')
  return account
}

export function getSession():Session|null {
  const account=currentAccount()
  return account?{user:{id:account.id}}:null
}

export function observeSession(listener:()=>void) {
  const storage=(event:StorageEvent)=>{ if(event.key===key || event.key===null) listener() }
  window.addEventListener(changed,listener)
  window.addEventListener('storage',storage)
  return ()=>{window.removeEventListener(changed,listener);window.removeEventListener('storage',storage)}
}

export async function signIn(email:string,password:string,remember:boolean) {
  const normalizedEmail = normalizeEmail(email)
  const account = readWorkspace().profiles.find(person => normalizeEmail(person.email) === normalizedEmail)
  if (!account) {
    throw new Error(hasSavedWorkspace()
      ? 'This account is unavailable in this browser workspace. Check the email or ask an Admin to create the account here.'
      : 'This is a fresh browser workspace. Use the Staff test account (staff@exceed.example), or ask an Admin to provision your account in the hosted workspace.')
  }
  if (account.password !== password || !canSignIn(account)) throw new Error('Invalid email or password.')
  const sessionStore = remember ? localStorage : sessionStorage
  const otherStore = remember ? sessionStorage : localStorage
  otherStore.removeItem(key)
  sessionStore.setItem(key,account.id)
  window.dispatchEvent(new Event(changed))
}

export async function signOut() {
  sessionStorage.removeItem(key)
  localStorage.removeItem(key)
  window.dispatchEvent(new Event(changed))
}

export async function changeAccountPassword(current: string, password: string) {
  if (requireAccount().password !== current) throw new Error('Current password is incorrect.')
  await updatePassword(password)
}

export async function updatePassword(password:string) {
  const actor=requireAccount()
  if(password.length<12) throw new Error('Use at least 12 characters.')
  const db=readWorkspace()
  const account=db.profiles.find(person=>person.id===actor.id)!
  account.password=password
  writeWorkspace(db)
}
