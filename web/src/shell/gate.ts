import { useSyncExternalStore } from 'react'

/** The front-page gate. Not authorization: real Google sign-in comes later. Pressing the front page's button sets this
 * flag in localStorage, so it carries across tabs, reloads and direct links the way a session would; Sign out clears it
 * and every open tab returns to the front page. */
export const ENTERED_KEY = 'tao.entered'

// Stands in for storage when localStorage cannot be written (blocked storage): the flag then lasts until a reload.
// The shared test setup also sets it (resetGate(true)), so tests start inside the app whatever they do to storage.
let memory = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function hasEntered(): boolean {
  if (memory) return true
  try { return localStorage.getItem(ENTERED_KEY) === '1' } catch { return false }
}
/** The front page's button: remember that the person came in. */
export function enter() {
  try { localStorage.setItem(ENTERED_KEY, '1') } catch { memory = true }
  emit()
}
/** Sign out: forget it, so the front page shows again. */
export function leave() {
  memory = false
  try { localStorage.removeItem(ENTERED_KEY) } catch { /* nothing stored */ }
  emit()
}
/** Tests only: start inside the app (true) or from what storage says (false). */
export function resetGate(inside: boolean) { memory = inside; emit() }

// Another tab pressed the button or signed out (key null: storage was cleared).
const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === ENTERED_KEY) emit() }
function subscribe(l: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  listeners.add(l)
  return () => {
    listeners.delete(l)
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** True once the person pressed the front page's button (in this or another tab). */
export function useEntered(): boolean {
  return useSyncExternalStore(subscribe, hasEntered, hasEntered)
}
