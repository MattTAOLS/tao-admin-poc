// @vitest-environment jsdom
import '@/design/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { ENTERED_KEY, resetGate, hasEntered } from '../gate'
import { headerStore } from '../header'
import { sessionStore } from '../session'
import { mockApi } from './mockApi'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname}</output> }
const renderAt = (p: string) => render(<MemoryRouter initialEntries={[p]}><App /><Where /></MemoryRouter>)
const where = () => screen.getByTestId('where').textContent
const button = () => screen.getByRole('button', { name: 'Continue with Google' })

let calls: ReturnType<typeof mockApi>
// The shared setup starts every test inside the app; these start from what storage says: nothing.
beforeEach(() => { localStorage.clear(); headerStore.clear(); sessionStore.reset(); resetGate(false); calls = mockApi({}) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('front page', () => {
  it('shows at / when the flag is absent: one h1, the maker line, the button and the line that says what it does', () => {
    renderAt('/')
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['TAO Admin'])
    expect(screen.getByText('Portal')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'TAO' }).querySelectorAll('path').length).toBe(3)
    expect(screen.getByText('TAO Solutions').parentElement!.textContent).toBe('A TAO Solutions product')
    expect(button().tagName).toBe('BUTTON')
    expect(screen.getByText('Google sign-in is not switched on yet. This button opens the app.')).toBeTruthy()
    expect(document.title).toBe('TAO Admin · Sign in')
    expect(screen.getByTestId('front-portal').getAttribute('aria-hidden')).toBe('true')
    expect(screen.queryByText('Trouble signing in?')).toBeNull()
    expect(screen.queryByTestId('role-switcher')).toBeNull()
    expect(where()).toBe('/')
  })
  it('shows at a deep link too, keeps the address, and makes no network call', () => {
    renderAt('/admin/uploads')
    expect(button()).toBeTruthy()
    expect(where()).toBe('/admin/uploads')
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(calls).toEqual([])
  })
  it('the button sets the flag and shows the app at the requested path', async () => {
    renderAt('/admin/help')
    await userEvent.click(button())
    expect(localStorage.getItem(ENTERED_KEY)).toBe('1')
    expect(where()).toBe('/admin/help')
    expect(screen.getByRole('heading', { level: 1, name: 'Help & support' })).toBeTruthy()
    expect(screen.getByTestId('role-switcher')).toBeTruthy()
    expect(document.title).toBe('TAO Admin')
  })
  it('the button at / lands on the role home', async () => {
    renderAt('/')
    await userEvent.click(button())
    expect(where()).toBe('/admin')
  })
  it('works from the keyboard', async () => {
    renderAt('/')
    await userEvent.tab()
    expect(document.activeElement).toBe(button())
    await userEvent.keyboard('{Enter}')
    expect(screen.getByTestId('role-switcher')).toBeTruthy()
  })
  it('opens the app directly while the flag is set', () => {
    localStorage.setItem(ENTERED_KEY, '1')
    renderAt('/admin/help')
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Help & support' })).toBeTruthy()
  })
  it('any other stored value is not the flag', () => {
    localStorage.setItem(ENTERED_KEY, 'yes')
    renderAt('/admin')
    expect(button()).toBeTruthy()
  })
})

describe('sign out', () => {
  it('is the last item of the user card menu, clears the flag and shows the front page', async () => {
    localStorage.setItem(ENTERED_KEY, '1')
    renderAt('/admin')
    await userEvent.click(screen.getByTestId('role-switcher'))
    const menu = screen.getByRole('menu', { name: 'Sign in as (POC)' })
    const out = screen.getByRole('menuitem', { name: 'Sign out' })
    expect(menu.lastElementChild).toBe(out)
    await userEvent.click(out)
    expect(localStorage.getItem(ENTERED_KEY)).toBeNull()
    expect(button()).toBeTruthy()
    expect(screen.queryByTestId('role-switcher')).toBeNull()
    expect(document.title).toBe('TAO Admin · Sign in')
  })
  it('is reachable with the keyboard: End moves to it, Enter signs out', async () => {
    localStorage.setItem(ENTERED_KEY, '1')
    renderAt('/admin')
    screen.getByTestId('role-switcher').focus()
    await userEvent.keyboard('{ArrowUp}{End}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Sign out' }))
    await userEvent.keyboard('{Enter}')
    expect(button()).toBeTruthy()
  })
  it('in another tab returns this tab to the front page, and entering there opens this one (storage event)', () => {
    localStorage.setItem(ENTERED_KEY, '1')
    renderAt('/admin')
    expect(screen.getByTestId('role-switcher')).toBeTruthy()
    act(() => { localStorage.removeItem(ENTERED_KEY); window.dispatchEvent(new StorageEvent('storage', { key: ENTERED_KEY, newValue: null })) })
    expect(button()).toBeTruthy()
    act(() => { localStorage.setItem(ENTERED_KEY, '1'); window.dispatchEvent(new StorageEvent('storage', { key: ENTERED_KEY, newValue: '1' })) })
    expect(screen.getByTestId('role-switcher')).toBeTruthy()
  })
})

describe('storage that throws', () => {
  it('still shows the front page, lets the person in (kept in memory) and signs out', async () => {
    const boom = () => { throw new DOMException('blocked', 'SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    renderAt('/admin/help')
    expect(button()).toBeTruthy()
    await userEvent.click(button())
    expect(hasEntered()).toBe(true)
    expect(screen.getByTestId('role-switcher')).toBeTruthy()
    await userEvent.click(screen.getByTestId('role-switcher'))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(hasEntered()).toBe(false)
    expect(button()).toBeTruthy()
  })
})
