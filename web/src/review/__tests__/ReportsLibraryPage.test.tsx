// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, on, renderPage, setRole, type Call } from './helpers'
import { formatCurrency } from '@/design/components'
import ReportsLibraryPage, { partnerViewPath } from '../ReportsLibraryPage'
import type { Upload } from '../lib/types'
import uploadFx from './fixtures/upload-moneda.json'
import extractionFx from './fixtures/extraction-moneda.json'
import published from './fixtures/published.json'
import deals from './fixtures/deals.json'
import programs from './fixtures/programs.json'

const base = [
  on('GET', /^\/uploads\?status=published/, () => ({ body: published })),
  on('GET', /^\/master\/deals/, () => ({ body: deals })),
  on('GET', /^\/master\/programs/, () => ({ body: programs })),
]

describe('Reports library', () => {
  it('lists published reports by deal, newest period first, with partner view and review links', async () => {
    mockApi(base)
    renderPage(<ReportsLibraryPage />)
    await screen.findAllByText('Moneda Capital Corp.')
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(published.length)
    // Moneda before Xpedite; within a deal the latest period first
    expect(within(rows[0]).getByText('Moneda Capital Corp.')).toBeTruthy()
    expect(within(rows[0]).getByText('Jul 2026')).toBeTruthy()
    expect(within(rows[2]).getByText('May 2026')).toBeTruthy()
    expect(within(rows[3]).getByText('Xpedite Leasing')).toBeTruthy()
    expect(within(rows[3]).getByText('Aug 2026')).toBeTruthy()
    const review = within(rows[0]).getByRole('link', { name: /Review record/ })
    expect(review.getAttribute('href')).toMatch(/^\/admin\/uploads\/queue\/[0-9a-f-]{36}$/)
    expect(within(rows[0]).getByRole('link', { name: /Partner view/ }).getAttribute('href')).toBe(partnerViewPath(published.find(p => p.id === review.getAttribute('href')!.split('/').pop())!))
  })

  it('filters by deal', async () => {
    mockApi(base)
    renderPage(<ReportsLibraryPage />)
    await screen.findAllByText('Moneda Capital Corp.')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Deal' }), 'f-pil-2-0-xpedite-leasing')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(published.filter(p => p.deal_slug === 'f-pil-2-0-xpedite-leasing').length)
  })

  it('regenerates the dashboard for one program through the pop-up', async () => {
    const calls = mockApi([...base, on('POST', /^\/published\/regenerate$/, () => ({ status: 202, body: { queued: true, programs: ['f-pil-2-0'], publications: 7 } }))])
    renderPage(<ReportsLibraryPage />)
    await screen.findAllByText('Moneda Capital Corp.')
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate dashboard…' }))
    const dlg = await screen.findByRole('dialog', { name: 'Regenerate dashboard' })
    await userEvent.selectOptions(within(dlg).getByRole('combobox', { name: 'Program' }), 'f-pil-2-0')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Regenerate' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ program_slug: 'f-pil-2-0' })
    expect(await screen.findByText('F-PIL 2.0: rebuilt from 7 published reports.')).toBeTruthy()
  })

  it('analysts see the library without the regenerate action', async () => {
    setRole('tao_analyst')
    mockApi(base)
    renderPage(<ReportsLibraryPage />)
    await screen.findAllByText('Moneda Capital Corp.')
    expect(screen.queryByRole('button', { name: /Regenerate/ })).toBeNull()
  })

  it('partner roles get no access and no request', () => {
    setRole('investor_viewer')
    const calls = mockApi(base)
    renderPage(<ReportsLibraryPage />)
    expect(screen.getByText('You don’t have access')).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  // W5 (T-12). The upload and extraction are the recorded Moneda Aug 2026 ones; the one change is the upload's status
  // (published, version 1). 15,020,071.52 is R05's computed closing balance for that report.
  describe('Correct a value on the page (W5)', () => {
    const PTR = '/tranche_balance/closing'
    const REASON = 'Servicer confirmed the closing balance by email.'
    const pub = { ...(uploadFx as unknown as Upload), status: 'published', published_at: '2026-11-05T16:02:00+00:00', published_version: 1 } as Upload
    const open = async () => {
      const calls = mockApi([
        on('GET', /^\/uploads\?status=published/, () => ({ body: [pub] })),
        on('GET', /^\/uploads\/[^/]+\/extraction/, () => ({ body: extractionFx })),
        on('GET', /^\/uploads\/[^/]+\/(findings|edits|corrections)$/, () => ({ body: [] })),
        on('POST', /^\/uploads\/[^/]+\/corrections$/, () => ({ body: { id: 'c0a1b2c3-0000-4000-8000-000000000001', upload_id: pub.id, deal_slug: pub.deal_slug, collection_period: pub.collection_period,
          status: 'published', version: 2, edits: [], reason: REASON, note_to_partners: null, finding_counts: { block: 0, review: 0, note: 0 }, created_at: '2026-11-05T19:20:00+00:00', created_by: 'tao_admin' } })),
        ...base.slice(1),
      ])
      const view = renderPage(<ReportsLibraryPage />)
      await userEvent.click(await screen.findByRole('button', { name: /^Correct a value of Moneda Capital Corp\./ }))
      const dlg = await screen.findByRole('dialog', { name: 'Correct a published value' })
      const panel = await within(dlg).findByTestId('pick-panel')
      return { calls, dlg, panel, view }
    }
    const finish = async (dlg: HTMLElement, calls: Call[]) => {
      const input = within(dlg).getByRole('textbox', { name: 'New value for Tranche balance · closing' })
      await userEvent.click(input); await userEvent.paste('15020071.52')
      await userEvent.click(within(dlg).getByRole('textbox', { name: /^Reason/ })); await userEvent.paste(REASON)
      await userEvent.click(within(dlg).getByRole('button', { name: 'Correct and re-publish' }))
      await screen.findByTestId('correction-result')
      const post = calls.find(c => c.method === 'POST')!
      return { path: post.path, body: post.body }
    }

    it('shows the published report with Correct… on each number, and the page and the search send the same request', async () => {
      // Through the page: Correct… on the value where it is shown.
      const a = await open()
      expect(within(a.panel).getByRole('table', { name: 'Roll-forward by month' })).toBeTruthy()
      expect(within(a.panel).getByRole('table', { name: 'Covenants' })).toBeTruthy()
      expect(within(a.dlg).getByTestId('picked-count').textContent).toBe('No value picked yet.')
      await userEvent.click(within(a.panel).getByRole('button', { name: 'Correct Tranche balance, Closing' }))
      const row = within(within(a.dlg).getByRole('table', { name: 'Values to correct' })).getAllByRole('row')[1]
      expect(row.textContent).toContain('Tranche balance · closing')
      expect(row.textContent).toContain(formatCurrency(15019971.52))                       // the published (old) value
      expect(document.activeElement).toBe(within(a.dlg).getByRole('textbox', { name: 'New value for Tranche balance · closing' }))
      expect(within(a.dlg).getByTestId('picked-count').textContent).toMatch(/^1 value picked\./)
      // Picking the same value again does not add a second row.
      await userEvent.click(within(a.panel).getByRole('button', { name: 'Correct Tranche balance, Closing' }))
      expect(within(within(a.dlg).getByRole('table', { name: 'Values to correct' })).getAllByRole('row')).toHaveLength(2)
      const viaPage = await finish(a.dlg, a.calls)
      a.view.unmount()

      // Through the search field, as before.
      const b = await open()
      await userEvent.click(within(b.dlg).getByRole('searchbox', { name: /Value/ })); await userEvent.paste('tranche balance · closing')
      await userEvent.click(within(within(b.dlg).getByRole('list', { name: 'Matching values' })).getByRole('button', { name: /^Tranche balance · closing/ }))
      const viaSearch = await finish(b.dlg, b.calls)

      expect(viaPage).toEqual(viaSearch)
      expect(viaPage).toEqual({ path: `/uploads/${pub.id}/corrections`, body: { edits: [{ pointer: PTR, value: 15020071.52 }], reason: REASON, note_to_partners: null } })
    }, 120000)

    it('the search field filters the report shown, and a source link opens the page viewer', async () => {
      const { dlg, panel } = await open()
      const search = within(dlg).getByRole('searchbox', { name: /Value/ })
      await userEvent.click(search); await userEvent.paste('tranche balance · closing')
      expect(within(panel).queryByRole('table', { name: 'Covenants' })).toBeNull()
      expect(within(panel).queryByRole('table', { name: 'Roll-forward by month' })).toBeNull()
      expect([...panel.querySelectorAll('.rv-kv__label')].map(e => e.textContent)).toEqual(['Closing'])
      await userEvent.click(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing' }))
      expect(within(dlg).getByRole('table', { name: 'Values to correct' })).toBeTruthy()
      expect((search as HTMLInputElement).value).toBe('tranche balance · closing')   // picking on the page keeps the filter
      await userEvent.clear(search); await userEvent.click(search); await userEvent.paste('no such value')
      expect(within(panel).getByTestId('no-match').textContent).toBe('No value in the report matches the search.')
      await userEvent.clear(search)
      expect(within(panel).getByRole('table', { name: 'Covenants' })).toBeTruthy()
      await userEvent.click(within(panel).getByRole('button', { name: /^p\. \d+: Tranche balance, Closing, open source page$/ }))
      expect(await screen.findByRole('dialog', { name: /^Report page \d+/ })).toBeTruthy()
    }, 120000)
  })

  it('links to the deepest registered portfolio route', () => {
    // The admin shell registers the deal route since wave 3.
    expect(partnerViewPath({ program_slug: 'f-pil-2-0', deal_slug: 'x', collection_period: '2026-08' })).toBe('/admin/portfolio/f-pil-2-0/deals/x?period=2026-08')
  })
})
