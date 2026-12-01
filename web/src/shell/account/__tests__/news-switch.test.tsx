// @vitest-environment jsdom
// Wave H: Me.features.news hides news and adverse media on Notifications and Profile. Both states.
import '@/design/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, renderHook, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '@/shell/App'
import { KEY, USER_KEY } from '@/shell/roles'
import { sessionStore, useFeature } from '@/shell/session'
import { headerStore } from '@/shell/header'
import { mockApi, ME, PARTNER_ME } from '@/shell/__tests__/mockApi'

const TAO_ID = '00000000-0000-4000-8000-000000000001'
const PARTNER_ID = '00000000-0000-4000-8000-000000000006'
const NOW = new Date().toISOString()
const NEWS = /news|adverse/i
const ON = { companies: true, news: true }
const OFF = { companies: true, news: false }

function signIn(role: string, id: string, path: string) {
  localStorage.setItem(KEY, role); localStorage.setItem(USER_KEY, id); sessionStore.reset()
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}
const ITEMS = [
  { id: 'c1', kind: 'adverse_media', title: 'Adverse media: TLFC · litigation', link: '/admin/companies/tlfc#adverse', created_at: NOW, read_at: null },
  { id: 'c2', kind: 'negative_news', title: 'Negative news: Essex Lease Financial Corp.', link: '/admin/companies/essex#news', created_at: NOW, read_at: null },
  { id: 'c3', kind: 'report_late', title: 'Report late: Stride Capital · Oct 2026', link: '/admin/portfolio/f-pil-2-0/deals/f-pil-2-0-stride-capital', created_at: NOW, read_at: null, collection_period: '2026-10' },
]
const UNREAD = { total: 1, mentions: 0, reports: 1, system: 0 }
// The stored values for the two news kinds differ from the defaults, so a save that dropped or reset them would show.
const PREFS = [
  { kind: 'report_published', in_app: true, digest: 'daily', required: false },
  { kind: 'covenant_changed', in_app: true, digest: 'instant', required: true },
  { kind: 'adverse_media', in_app: false, digest: 'instant', required: false },
  { kind: 'negative_news', in_app: true, digest: 'instant', required: false },
  { kind: 'report_late', in_app: true, digest: 'daily', required: false },
]
const STORED_NEWS = [{ kind: 'adverse_media', in_app: false, digest: 'instant' }, { kind: 'negative_news', in_app: true, digest: 'instant' }]

beforeEach(() => { localStorage.clear(); headerStore.clear() })
afterEach(() => { vi.unstubAllGlobals() })

describe('useFeature', () => {
  it('is false while /me is being read and when the switch is off, true only when it is on', () => {
    sessionStore.reset()
    const { result } = renderHook(() => useFeature('news'))
    expect(sessionStore.get().features).toBeNull()
    expect(result.current).toBe(false)
    act(() => sessionStore.set({ features: OFF }))
    expect(result.current).toBe(false)
    act(() => sessionStore.set({ features: ON }))
    expect(result.current).toBe(true)
    act(() => sessionStore.reset())
  })
})

describe('Notifications with news off', () => {
  for (const [name, me] of [['no features in the reply (older API)', ME()], ['news: false', ME({ features: OFF })]] as const) {
    it(`${name}: existing news notifications are not shown and nothing on the screen mentions news or adverse media`, async () => {
      mockApi({ 'GET /me': me, 'GET /notifications/unread-count': UNREAD, 'GET /notifications': ITEMS })
      signIn('tao_admin', TAO_ID, '/admin/notifications?tab=reports')
      const rows = await screen.findAllByTestId('notification')
      expect(rows.length).toBe(1)
      expect(rows[0].textContent).toContain('Report late: Stride Capital')
      expect(screen.getByText('Late reports')).toBeTruthy()
      expect(screen.queryByText('Companies you follow')).toBeNull()
      expect(document.body.textContent).not.toMatch(NEWS)
    })
  }
  it('a list holding only news notifications reads as empty', async () => {
    mockApi({ 'GET /me': ME({ features: OFF }), 'GET /notifications/unread-count': UNREAD, 'GET /notifications': ITEMS.slice(0, 2) })
    signIn('tao_admin', TAO_ID, '/admin/notifications')
    expect(await screen.findByText('No notifications yet')).toBeTruthy()
    expect(screen.queryAllByTestId('notification').length).toBe(0)
  })
  it('partner: no "Companies you follow" line and no news text', async () => {
    mockApi({ 'GET /me': { ...PARTNER_ME(), features: OFF }, 'GET /notifications/unread-count': UNREAD, 'GET /notifications': ITEMS.slice(0, 2) })
    signIn('investor_viewer', PARTNER_ID, '/investor/notifications')
    expect(await screen.findByText('How you are notified')).toBeTruthy()
    await screen.findByText('No notifications yet')
    expect(screen.queryByText('Companies you follow')).toBeNull()
    expect(screen.queryByText('Late reports')).toBeNull()
    expect(document.body.textContent).not.toMatch(NEWS)
  })
})

describe('Notifications with news on', () => {
  it('reads as before: all three rows and the "Companies you follow" line', async () => {
    mockApi({ 'GET /me': ME({ features: ON }), 'GET /notifications/unread-count': UNREAD, 'GET /notifications': ITEMS })
    signIn('tao_admin', TAO_ID, '/admin/notifications?tab=reports')
    expect((await screen.findAllByTestId('notification')).length).toBe(3)
    expect(screen.getByText('Companies you follow')).toBeTruthy()
    expect(screen.getByText('Adverse media and negative news for companies you follow, and a late report for deals you receive. They sit under Reports.')).toBeTruthy()
    expect(screen.queryByText('Late reports')).toBeNull()
  })
})

describe('Profile notification preferences with news off', () => {
  const routes = (me: unknown) => ({
    'GET /me': me, 'GET /notifications/unread-count': UNREAD, 'GET /me/notification-prefs': PREFS, 'GET /audit': [],
    'PUT /me/notification-prefs': (c: { body: unknown }) => ({ body: (c.body as { kind: string }[]).map(p => ({ ...p, required: p.kind === 'covenant_changed' })) }),
  })
  it('does not list the two news kinds, and nothing on the screen mentions news or adverse media', async () => {
    mockApi(routes(ME({ features: OFF })))
    signIn('tao_admin', TAO_ID, '/admin/settings/profile')
    expect(await screen.findByRole('checkbox', { name: 'Report late: in the portal' })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'Adverse media: in the portal' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Negative news: in the portal' })).toBeNull()
    expect(document.body.textContent).not.toMatch(NEWS)
  })
  it('Save sends the two hidden kinds back as stored; Reset to defaults sends only them', async () => {
    const calls = mockApi(routes(ME({ features: OFF })))
    signIn('tao_admin', TAO_ID, '/admin/settings/profile')
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Report published: in the portal' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    const sent = calls.find(c => c.method === 'PUT')!.body as { kind: string }[]
    expect(sent.find(p => p.kind === 'report_published')).toEqual({ kind: 'report_published', in_app: false, digest: 'daily' })
    expect(sent.filter(p => p.kind === 'adverse_media' || p.kind === 'negative_news')).toEqual(STORED_NEWS)
    expect(sent.length).toBe(PREFS.length)
    // The answer still holds them, and they are still not listed.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Reset to defaults' }) as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByRole('checkbox', { name: 'Adverse media: in the portal' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    await waitFor(() => expect(calls.filter(c => c.method === 'PUT').length).toBe(2))
    expect(calls.filter(c => c.method === 'PUT').at(-1)!.body).toEqual(STORED_NEWS)
  })
})

describe('Profile notification preferences with news on', () => {
  it('lists the two news kinds with their help text, and Reset to defaults sends an empty list', async () => {
    const calls = mockApi({ 'GET /me': ME({ features: ON }), 'GET /notifications/unread-count': UNREAD, 'GET /me/notification-prefs': PREFS, 'GET /audit': [], 'PUT /me/notification-prefs': PREFS })
    signIn('tao_admin', TAO_ID, '/admin/settings/profile')
    expect(await screen.findByRole('checkbox', { name: 'Adverse media: in the portal' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Negative news: in the portal' })).toBeTruthy()
    expect(screen.getByText('A news item screened Negative on a company you follow.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    expect(calls.find(c => c.method === 'PUT')!.body).toEqual([])
  })
})
