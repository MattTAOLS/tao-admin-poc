// @vitest-environment jsdom
/** News and adverse media are behind Me.features.news (decision 2026-12-01). Off (false, or null while /me is read):
 * System settings and the Audit log show nothing about news and call no /news/ route. On: as before. */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderPage, fakeApi, DEALS, PARTNERS, PROGRAMS } from './helpers'
import './matchers'
import type { AuditEntry } from '../data'

vi.mock('@/shell/api', () => ({ api: vi.fn(), apiBlob: vi.fn() }))
import { api } from '@/shell/api'
import { sessionStore } from '@/shell/session'
import type { Features } from '@/shell/types'
import AuditLogPage, { torontoMonth } from '../AuditLogPage'
import SystemSettingsPage from '../SystemSettingsPage'
import { auditScope } from '../data'
import { isNewsEntry } from '../features'
import type { Setting } from '../settings'

const mockApi = vi.mocked(api)
const NEWS_WORDS = /news|adverse/i
const newsCalls = () => mockApi.mock.calls.filter(([p]) => p.startsWith('/news'))
const setNews = (f: Features | null) => sessionStore.set({ features: f })
const OFF: [string, Features | null][] = [['false', { companies: true, news: false }], ['not read yet (null)', null]]
const ON: Features = { companies: true, news: true }

beforeEach(() => { mockApi.mockReset() })

// ---- System settings ----
const SET_PATH = '/admin/settings/system'
const DEFAULTS = {
  tao_admin: [
    { kind: 'report_needs_review', in_app: true, digest: 'instant' }, { kind: 'covenant_changed', in_app: true, digest: 'instant', required: true },
    { kind: 'adverse_media', in_app: true, digest: 'instant' }, { kind: 'negative_news', in_app: false, digest: 'daily' },
  ],
  tao_analyst: [{ kind: 'report_needs_review', in_app: true, digest: 'instant' }, { kind: 'adverse_media', in_app: false, digest: 'instant' }],
}
const SETTINGS: Setting[] = [
  { key: 'partner_notifications_enabled', value: false, updated_at: null, updated_by: null },
  { key: 'reporting_calendar', value: {}, updated_at: null, updated_by: null },
  { key: 'notification_defaults', value: DEFAULTS, updated_at: null, updated_by: null },
  { key: 'publish_note_templates', value: { new_report: 'Report for {deal_name} is ready.', correction: 'Corrected: {change_list}.' }, updated_at: null, updated_by: null },
  // a stored value the news form would refuse (cap 0): it must not block saving the other settings while news is off
  { key: 'company_feeds', value: { enabled: true, run_at: '06:00', time_zone: 'America/Toronto', sources: ['gdelt'], daily_cap: 0 }, updated_at: null, updated_by: null },
  { key: 'company_profiles_partner_enabled', value: false, updated_at: null, updated_by: null },
]
const put = (key: string) => (_p: string, i?: RequestInit) => ({ key, value: JSON.parse(String(i!.body)).value, updated_at: '2026-12-01T15:00:00Z', updated_by: 'tao_admin' })
const settingsApi = () => fakeApi({
  'GET /settings': SETTINGS, 'GET /master/programs': PROGRAMS, 'GET /master/deals': DEALS, 'GET /master/partners': PARTNERS,
  'GET /news/runs': [], 'GET /news/sources': { secret_key_set: true, sources: [] },
  'PUT /settings/notification_defaults': put('notification_defaults'), 'PUT /settings/company_profiles_partner_enabled': put('company_profiles_partner_enabled'),
})
const puts = () => mockApi.mock.calls.filter(([, i]) => i?.method === 'PUT').map(([p, i]) => ({ path: p, body: JSON.parse(String(i!.body)) }))
const openSettings = async () => {
  mockApi.mockImplementation(settingsApi())
  renderPage(SET_PATH, [[SET_PATH, <SystemSettingsPage />]])
  return screen.findByRole('navigation', { name: 'Settings sections' })
}

describe('System settings with news off', () => {
  it.each(OFF)('features.news %s: nothing about news or adverse media, and no /news/ call', async (_n, f) => {
    setNews(f)
    const toc = await openSettings()
    expect([...toc.querySelectorAll('a')].map(a => a.textContent)).toEqual([
      '1 Programs and deals', '2 Validation rules', '3 Reporting calendar', '4 Notifications', '5 Companies',
      '6 Data retention and audit', '7 Partner branding', '8 Integrations', '9 Maintenance',
    ])
    // the settings that stay
    expect(screen.getByRole('switch', { name: 'Partner notifications' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Reporting calendar' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Default notifications per role' })).toHaveTextContent('Report waiting for approval')
    expect(screen.getByLabelText(/Note to partners: new report/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: /5 · Companies/ })).getByRole('switch', { name: 'Partners can see company pages' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /6 · Data retention and audit/ })).toBeInTheDocument()
    expect(screen.getByText(/Rule catalogue/)).toBeInTheDocument()
    // nothing of the news area
    expect(screen.queryByRole('switch', { name: 'Daily news search' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Re-check stories' })).toBeNull()
    expect(document.getElementById('set-sources')).toBeNull()
    expect(document.body.innerHTML).not.toMatch(NEWS_WORDS)
    await new Promise(r => setTimeout(r, 20))
    expect(newsCalls()).toEqual([])
  })

  it('saving notification defaults sends the hidden adverse media and negative news rows back unchanged, and never the news setting', async () => {
    setNews({ companies: true, news: false })
    await openSettings()
    const table = screen.getByRole('table', { name: 'Default notifications per role' })
    expect(within(table).getAllByRole('row')).toHaveLength(3) // header, report_needs_review, covenant_changed
    await userEvent.click(within(table).getByRole('checkbox', { name: /Report waiting for approval, TAO Admin, in-app/ }))
    await userEvent.click(within(screen.getByRole('region', { name: /5 · Companies/ })).getByRole('switch', { name: 'Partners can see company pages' }))
    // the stored news setting has a value the news form refuses; Save is still offered
    const save = screen.getAllByRole('button', { name: 'Save changes' })[0]
    expect((save as HTMLButtonElement).disabled).toBe(false)
    await userEvent.click(save)
    const dlg = await screen.findByRole('dialog')
    expect(dlg.innerHTML).not.toMatch(NEWS_WORDS)
    await userEvent.type(within(dlg).getByLabelText(/Reason/), 'Fewer alerts')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Save 2 changes' }))
    await waitFor(() => expect(puts()).toHaveLength(2))
    expect(puts()).toEqual([
      { path: '/settings/notification_defaults', body: { reason: 'Fewer alerts', value: {
        tao_admin: [{ ...DEFAULTS.tao_admin[0], in_app: false }, DEFAULTS.tao_admin[1], DEFAULTS.tao_admin[2], DEFAULTS.tao_admin[3]],
        tao_analyst: DEFAULTS.tao_analyst,
      } } },
      { path: '/settings/company_profiles_partner_enabled', body: { reason: 'Fewer alerts', value: true } },
    ])
    expect(newsCalls()).toEqual([])
  })
})

describe('System settings with news on', () => {
  it('shows the news area as before and reads the runs and the sources', async () => {
    setNews(ON)
    const toc = await openSettings()
    expect(toc).toHaveTextContent('5 Companies and news')
    expect(toc).toHaveTextContent('6 News sources')
    expect(toc).toHaveTextContent('10 Maintenance')
    const sec = screen.getByRole('region', { name: /5 · Companies and news/ })
    expect(within(sec).getByRole('switch', { name: 'Daily news search' })).toBeChecked()
    expect(within(sec).getByRole('button', { name: 'Run now' })).toBeInTheDocument()
    expect(within(sec).getByRole('button', { name: 'Re-check stories' })).toBeInTheDocument()
    expect(within(sec).getByText(/They see an adverse media item only after a TAO Admin marks it reviewed/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /6 · News sources/ })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /7 · Data retention and audit/ })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Default notifications per role' })
    expect(within(table).getAllByRole('row')).toHaveLength(5)
    expect(table).toHaveTextContent('adverse_media')
    expect(table).toHaveTextContent('negative_news')
    await waitFor(() => expect(newsCalls().map(([p]) => p).sort()).toEqual(['/news/runs?limit=10', '/news/sources']))
  })
})

// ---- Audit log ----
const AUD_PATH = '/admin/settings/users/audit'
const CUR = torontoMonth(new Date())
const at = (h: number) => `${CUR}-01T${String(h).padStart(2, '0')}:00:00Z`
const e = (o: Partial<AuditEntry> & Pick<AuditEntry, 'id' | 'at' | 'action'>): AuditEntry =>
  ({ actor_role: 'tao_admin', actor_label: 'A. Patel', upload_id: null, finding_id: null, reason: null, detail: {}, ...o })
const ENTRIES: AuditEntry[] = [
  e({ id: 'n1', at: at(20), action: 'company_change', reason: 'Trades as Stride Cap', detail: { company_slug: 'stride-capital', company_name: 'Stride Capital', change: 'updated', before: { aliases: [] }, after: { aliases: ['Stride Cap'] } } }),
  e({ id: 'n2', at: at(19), action: 'adverse_change', detail: { company_slug: 'moneda-capital-corp', category: 'litigation', title: 'Lender sues equipment dealer', state: 'reviewed', note: 'No exposure.' } }),
  e({ id: 'n3', at: at(18), action: 'news_run', detail: { trigger: 'manual' } }),
  e({ id: 'n4', at: at(17), action: 'news_run', detail: { trigger: 'recheck' } }),
  e({ id: 'n5', at: at(16), action: 'news_source_change', detail: { provider: 'brave', label: 'Brave Search', enabled: { before: false, after: true } } }),
  e({ id: 'n6', at: at(15), action: 'settings_change', reason: 'Pilot', detail: { key: 'company_feeds', before: { enabled: false }, after: { enabled: true } } }),
  e({ id: 'n7', at: at(14), action: 'settings_change', reason: 'Go live', detail: { key: 'partner_notifications_enabled', before: false, after: true } }),
]
const auditApi = () => fakeApi({
  'GET /master/deals': DEALS, 'GET /master/programs': PROGRAMS, 'GET /uploads': [], 'GET /users': [],
  'GET /audit': (p: string) => {
    const q = new URLSearchParams(p.split('?')[1] ?? '')
    return ENTRIES.filter(x => !q.get('scope') || auditScope(x) === q.get('scope')).filter(x => !q.get('action') || x.action === q.get('action'))
  },
  'GET /audit/months': () => [{ month: CUR, count: ENTRIES.length }],
})
const openAudit = async (search = '?tab=platform') => {
  mockApi.mockImplementation(auditApi())
  renderPage(`${AUD_PATH}${search}`, [[AUD_PATH, <AuditLogPage />]])
  return screen.findByRole('table', { name: 'Audit log' })
}
const platformOptions = () => [...document.querySelectorAll('optgroup[label="Platform"] option')].map(o => o.textContent)
const auditCalls = () => mockApi.mock.calls.map(([p]) => p).filter(p => p.startsWith('/audit?'))

describe('Audit log with news off', () => {
  it('knows which entries are about news', () => {
    expect(ENTRIES.filter(isNewsEntry).map(x => x.id)).toEqual(['n2', 'n3', 'n4', 'n5', 'n6'])
  })

  it.each(OFF)('features.news %s: news actions are not offered and news entries are not listed', async (_n, f) => {
    setNews(f)
    const table = await openAudit()
    await waitFor(() => expect(within(table).getByText('Company change')).toBeInTheDocument())
    expect(within(table).getByText('Settings change')).toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(3) // header and the two entries that are not about news
    expect(platformOptions()).toEqual(['Master data change', 'Export', 'User change', 'Own settings changed', 'Settings change', 'Company change', 'Company note', 'Company note edited'])
    expect(document.body.innerHTML).not.toMatch(NEWS_WORDS)
    expect(newsCalls()).toEqual([])
  })

  it('a news action in the URL (an old link) is not applied', async () => {
    setNews({ companies: true, news: false })
    const table = await openAudit('?tab=platform&action=news_run')
    await waitFor(() => expect(within(table).getByText('Company change')).toBeInTheDocument())
    expect(auditCalls().some(p => p.includes('news_run'))).toBe(false)
    expect((screen.getByLabelText('Action') as HTMLSelectElement).value).toBe('')
    // the page itself; the test's own location read-out still carries the old link
    expect(document.querySelector('.adm-stack')!.innerHTML).not.toMatch(NEWS_WORDS)
  })

  it('search leaves news entries out of the results and the count', async () => {
    setNews({ companies: true, news: false })
    mockApi.mockImplementation(auditApi())
    renderPage(`${AUD_PATH}?q=patel`, [[AUD_PATH, <AuditLogPage />]])
    expect(await screen.findByText(/^2 results in 1 month/)).toBeInTheDocument()
    expect(document.body.innerHTML.replace(/patel/gi, '')).not.toMatch(NEWS_WORDS)
  })
})

describe('Audit log with news on', () => {
  it('offers the news actions and lists the news entries as before', async () => {
    setNews(ON)
    const table = await openAudit()
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(8))
    expect(platformOptions()).toEqual(expect.arrayContaining(['Adverse media decision', 'News run', 'News source change']))
    expect(within(table).getAllByText('News run')).not.toHaveLength(0)
    expect(within(table).getByText('News source change')).toBeInTheDocument()
    expect(within(table).getByText('Adverse media decision')).toBeInTheDocument()
    expect(within(table).getByText('News search')).toBeInTheDocument()
  })

  it('a news action in the URL filters the list', async () => {
    setNews(ON)
    await openAudit('?tab=platform&action=news_run')
    await waitFor(() => expect(auditCalls().some(p => p.includes('action=news_run'))).toBe(true))
  })
})
