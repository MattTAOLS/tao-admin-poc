// @vitest-environment jsdom
/** Wave H: news and adverse media hidden while Me.features.news is off (or not known yet). The Companies list, the
 * Companies section of the Portfolio Executive Summary and the Company profile show nothing about news or adverse media
 * and call no news or adverse route. The same pages with the switch on are covered by companies.test.tsx and
 * profile.test.tsx (their setup turns it on); one test here checks the on state side by side. */
import '@/design/test-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { headerStore } from '@/shell/header'
import { sessionStore } from '@/shell/session'
import { SignalsSection, withoutNewsSignals } from '../companies/sections'
import type { CompanyRow, WatchSignal } from '../companies/types'
import { companiesCsv, readFilters } from '../companies/util'
import { ANALYST } from './companyFixtures'
import { renderAt, setup, signIn, state } from './companyApi'

beforeEach(() => { setup({ news: false }); headerStore.clear() })
afterEach(() => { vi.unstubAllGlobals() })

const ESSEX = '/admin/companies/essex-lease-financial-corp'
const NEWS = /news|adverse/i
const table = () => screen.findByRole('table', { name: 'Lending companies' }, { timeout: 15_000 })
const bodyRows = (t: HTMLElement) => within(t).getAllByRole('row').slice(1)
const headers = (t: HTMLElement) => within(t).getAllByRole('columnheader').map(h => h.textContent?.trim())
const where = () => screen.getByTestId('where').textContent!
const ready = () => screen.findByRole('heading', { name: 'What to watch' }, { timeout: 15_000 })
/** Every route the page asked for that belongs to news or adverse media. */
const newsCalls = () => state.calls.filter(c => /\/news|\/adverse/.test(c.path)).map(c => `${c.method} ${c.path}`)
/** Visible text plus the words only assistive tech or a hover gets. */
const pageWords = () => [(document.body.textContent ?? '').replace(screen.queryByTestId('where')?.textContent ?? '', ''), // the test's own URL readout
  ...[...document.querySelectorAll('[title],[aria-label],[placeholder]')].flatMap(e => [e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('placeholder')])].join(' ')

describe('Companies list, news off', () => {
  it('TAO: no news or adverse media column, filter, count or wording, and no news or adverse fetch', async () => {
    renderAt('/admin/companies', 'tao_admin')
    const t = await table()
    expect(bodyRows(t)).toHaveLength(10)
    expect(headers(t)).toEqual(['Following', 'Company', 'Program(s)', 'Industry', 'Latest month', 'Status', 'Balance', 'Delinquency', 'Notes'].map(h => (h === 'Following' ? '★' : h)))
    expect(screen.queryByLabelText('Adverse media')).toBeNull()
    expect(screen.queryByText('Adverse media to review')).toBeNull()
    expect(pageWords()).not.toMatch(NEWS)
    expect(headerStore.get()?.subtitle ?? '').not.toMatch(NEWS)
    expect(newsCalls()).toEqual([])
    // The rest of the list is as before.
    const essex = bodyRows(t).find(r => r.textContent!.includes('Essex Lease Financial Corp.'))!
    expect(essex.textContent).toContain('$179,272,568')
    expect(essex.textContent).toContain('0 breach · 1 watch')
  }, 60_000)

  it('an old link with the adverse media filter loads the list unfiltered, and the next filter change drops it from the URL', async () => {
    renderAt('/admin/companies?adverse=to_review', 'tao_admin')
    const t = await table()
    expect(bodyRows(t)).toHaveLength(10)
    expect(screen.getByText(/^10 of 10 companies$/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'flagged')
    expect(where()).toBe('/admin/companies?status=flagged')
    expect(bodyRows(await table())).toHaveLength(5)
  }, 60_000)

  it('the same link with news on still filters (as today)', async () => {
    setup()
    renderAt('/admin/companies?adverse=to_review', 'tao_admin')
    const t = await table()
    expect(bodyRows(t)).toHaveLength(1)
    expect(headers(t)).toContain('Adverse media')
    expect((screen.getByLabelText('Adverse media') as HTMLSelectElement).value).toBe('to_review')
  }, 60_000)

  it('partners: no news or adverse media column or filter either', async () => {
    renderAt('/investor/companies', 'investor_viewer')
    const t = await table()
    expect(headers(t)).toEqual(['★', 'Company', 'Program(s)', 'Industry', 'Latest month', 'Status', 'Balance', 'Delinquency'])
    expect(pageWords()).not.toMatch(NEWS)
    expect(newsCalls()).toEqual([])
  }, 60_000)

  it('news not known yet (Me.features still being read) reads as off', async () => {
    sessionStore.set({ features: null })
    renderAt('/admin/companies?adverse=clear', 'tao_admin')
    const t = await table()
    expect(bodyRows(t)).toHaveLength(10)
    expect(pageWords()).not.toMatch(NEWS)
  }, 60_000)

  it('readFilters ignores the adverse value while off; the CSV has no news or adverse media column', () => {
    const s = new URLSearchParams('status=watch&adverse=clear')
    expect(readFilters(s, false)).toMatchObject({ status: 'watch', adverse: '' })
    expect(readFilters(s)).toMatchObject({ status: 'watch', adverse: 'clear' })
    const row = { slug: 'x', name: 'X', deals: [], industry: null, status: 'OK', breach: 0, watch: 0, balance: 1, delinquency: { min: null, max: null, direction: null },
      news_7d: 3, adverse: { state: 'to_review', to_review: 2 }, following: false, notes: 1 } as unknown as CompanyRow
    const off = companiesCsv([row], true, false).trim().split('\r\n')
    expect(off[0]).not.toMatch(NEWS)
    expect(off[0].split(',')).toHaveLength(off[1].split(',').length)
    expect(off[1]).not.toContain('to review')
    const on = companiesCsv([row], true).trim().split('\r\n')
    expect(on[0]).toContain('News 7 days,Adverse media,Notes')
    expect(on[1]).toContain('3,2 to review,1')
  })
})

describe('Companies section on the Portfolio Executive Summary, news off', () => {
  it('has no news or adverse media column; the page says nothing about either', async () => {
    renderAt('/admin/portfolio', 'tao_admin')
    const t = await table()
    expect(bodyRows(t)).toHaveLength(10)
    expect(headers(t)).toEqual(['Company', 'Program(s)', 'Industry', 'Latest month', 'Covenant status', 'Delinquency'])
    await screen.findByRole('heading', { name: 'Flagged deals' })
    expect(pageWords()).not.toMatch(NEWS)
    expect(newsCalls()).toEqual([])
  }, 60_000)
})

describe('Company profile, news off', () => {
  it('TAO Admin: no news or adverse media section, record line, control or wording; no news or adverse route is called', async () => {
    signIn({ ...ANALYST, role: 'tao_admin' })
    renderAt(ESSEX, 'tao_admin')
    await ready()
    await screen.findByRole('heading', { name: 'Restatements and corrections' })
    await screen.findByRole('heading', { name: 'Documents' })
    const hs = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent!.replace('TAO only', '').trim())
    expect(hs).not.toContain('Latest news')
    expect(hs).not.toContain('Adverse media screening')
    expect(hs).toContain('Watchlist')
    expect(hs).not.toContain('Watchlist and alerts')
    for (const t of ['Analyst notes', 'Key contacts', 'Documents', 'Performance from the monthly reports']) expect(hs).toContain(t)
    expect(document.getElementById('news')).toBeNull()
    expect(document.getElementById('adverse')).toBeNull()
    expect(screen.queryByTestId('news-search')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull()
    expect(screen.queryByLabelText(/Show excluded/)).toBeNull()
    expect(within(document.getElementById('alerts')!).getByText('Follow to add this company to your watchlist.')).toBeTruthy()
    expect(document.querySelector('a[href="#news"], a[href="#adverse"]')).toBeNull()
    expect(pageWords()).not.toMatch(NEWS)
    // "View as partner" has nothing about news to show either.
    await userEvent.click(screen.getByRole('button', { name: 'View as partner' }))
    expect(pageWords()).not.toMatch(NEWS)
    await waitFor(() => expect(state.calls.some(c => c.path.endsWith('/notes'))).toBe(true))
    expect(newsCalls()).toEqual([])
    // The list row was read only for the adverse media state: not read now.
    expect(state.calls.some(c => c.path === '/companies')).toBe(false)
  }, 60_000)

  it('partners: the same, and following says nothing about alerts', async () => {
    renderAt('/investor/companies/essex-lease-financial-corp', 'investor_viewer')
    await ready()
    await screen.findByRole('heading', { name: 'Documents' })
    expect(document.getElementById('news')).toBeNull()
    expect(document.getElementById('adverse')).toBeNull()
    expect(pageWords()).not.toMatch(NEWS)
    expect(pageWords()).not.toMatch(/alert/i)
    expect(newsCalls()).toEqual([])
  }, 60_000)

  it('Edit record has no news search fields and never sends news_search', async () => {
    renderAt(ESSEX, 'tao_admin')
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'Edit record' }))
    const dlg = screen.getByRole('dialog', { name: /Edit record/ })
    expect(within(dlg).queryByTestId('news-search-edit')).toBeNull()
    expect(within(dlg).queryByLabelText('Context words')).toBeNull()
    expect(within(dlg).queryByLabelText('Exclusion phrases')).toBeNull()
    expect(dlg.textContent).not.toMatch(NEWS)
    fireEvent.change(within(dlg).getByLabelText('Headquarters'), { target: { value: 'Toronto, ON' } })
    fireEvent.change(within(dlg).getByLabelText(/Reason/), { target: { value: 'From the servicing agreement' } })
    await userEvent.click(within(dlg).getByRole('button', { name: 'Save record' }))
    const patch = state.calls.find(c => c.method === 'PATCH')!
    expect(patch.path).toBe('/companies/essex-lease-financial-corp')
    expect(patch.body).toEqual({ headquarters: 'Toronto, ON', reason: 'From the servicing agreement' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // The saved record (the API answers with news_search) still shows no news search line.
    expect(screen.queryByTestId('news-search')).toBeNull()
    expect(newsCalls()).toEqual([])
  }, 60_000)

  it('What to watch drops signals that come from news or adverse media and keeps the report signals', () => {
    const sig = (title: string, kind: string, anchor: string): WatchSignal => ({ kind, severity: 'info', title, detail: 'd', anchor })
    const all = [sig('Covenant near limit', 'covenant_near_limit', 'covenant-history'), sig('Negative stories', 'negative_news', 'news'),
      sig('Open items', 'adverse_media', 'adverse'), sig('Pointing at the stories', 'other', 'news'), sig('Report late', 'report_late', 'record')]
    const kept = withoutNewsSignals(all)
    expect(kept.map(s => s.title)).toEqual(['Covenant near limit', 'Report late'])
    render(<SignalsSection period="2026-07" signals={kept} />)
    expect(screen.getByText(/2 signals/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/stories|Open items/)
  })
})

describe('Company profile, news on (as today)', () => {
  it('shows the news and adverse media sections and reads their routes', async () => {
    setup()
    renderAt(ESSEX, 'tao_admin')
    await ready()
    expect(await screen.findByRole('heading', { name: 'Latest news' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Adverse media screening' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Watchlist and alerts' })).toBeTruthy()
    expect(screen.getByTestId('news-search')).toBeTruthy()
    await waitFor(() => expect(newsCalls()).toEqual(expect.arrayContaining([
      'GET /companies/essex-lease-financial-corp/news?days=30', 'GET /companies/essex-lease-financial-corp/adverse'])))
  }, 60_000)
})
