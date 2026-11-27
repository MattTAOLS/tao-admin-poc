// @vitest-environment jsdom
/// <reference types="node" />
// Wave F, W7 (tester request EN-002): Upload report shows where the chosen deal stands.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, within, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import './matchers'
import { renderPage, fakeApi, httpError, DEALS, PROGRAMS, upload } from './helpers'

vi.mock('@/shell/api', () => ({ api: vi.fn() }))
import { api } from '@/shell/api'
import UploadReportPage from '../UploadReportPage'
import { addMonths, dealStanding } from '../ui'

const mockApi = vi.mocked(api)
const route: [string, JSX.Element][] = [['/admin/uploads/new', <UploadReportPage />]]

// The real reference deal: its slug and period come from docs/dashboard-json, nothing is typed in by hand.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ref = JSON.parse(readFileSync(resolve(__dirname, '../../../../docs/dashboard-json/move-trust-dynamic-capital.dashboard.json'), 'utf8')) as { deal_slug: string; collection_period: string }
const [monthName, year] = ref.collection_period.split(' ')
/** "July 2026" in the reference file → "2026-07". */
const REF_PERIOD = `${year}-${String(MONTHS.indexOf(monthName) + 1).padStart(2, '0')}`
const NEXT = addMonths(REF_PERIOD, 1)
const DYNAMIC = ref.deal_slug
const STRIDE = 'f-pil-2-0-stride-capital'
const own = { deal_slug: DYNAMIC, program_slug: 'move-trust' }
const PUBLISHED = upload({ ...own, id: '9a1b2c3d-0000-4000-8000-00000000d001', collection_period: REF_PERIOD, reporting_period: REF_PERIOD, status: 'published',
  uploaded_at: '2026-08-20T14:00:00Z', published_at: '2026-08-21T15:20:00Z' })
const WAITING = upload({ ...own, id: '9a1b2c3d-0000-4000-8000-00000000d002', collection_period: NEXT, status: 'needs_review', uploaded_at: '2026-09-18T14:00:00Z' })

const calls: string[] = []
/** GET /uploads answers by deal_slug: Dynamic Capital has a publication and a newer upload, every other deal has nothing. */
function fake(over: Record<string, unknown> = {}) {
  return fakeApi({
    'GET /master/deals': DEALS, 'GET /master/programs': PROGRAMS,
    'GET /uploads': (p: string) => {
      calls.push(p)
      const q = new URLSearchParams(p.split('?')[1])
      return [WAITING, PUBLISHED].filter(u => u.deal_slug === q.get('deal_slug')
        && (!q.get('status') || u.status === q.get('status')) && (!q.get('collection_period') || u.collection_period === q.get('collection_period')))
    },
    ...over,
  })
}
const standing = () => screen.findByRole('status', { name: 'Where this deal stands' })
const periodInput = () => screen.getByLabelText(/^Collection period/) as HTMLInputElement
const pickDeal = async (slug: string) => userEvent.selectOptions(await screen.findByLabelText(/^Deal/), slug)

beforeEach(() => { mockApi.mockReset(); calls.length = 0 })

describe('Upload report: where the deal stands', () => {
  it('reads the reference deal as July 2026', () => {
    expect(REF_PERIOD).toBe('2026-07')
    expect(NEXT).toBe('2026-08')
  })

  it('shows nothing about a deal until one is picked', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await screen.findByLabelText(/^Deal/)
    expect(screen.queryByRole('status', { name: 'Where this deal stands' })).toBeNull()
    expect(calls).toEqual([])
  })

  it('a deal with publications: last published period and date, latest upload with its status, next period suggested', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    const box = await standing()
    await waitFor(() => expect(box).toHaveTextContent(/Last published: Jul 2026, on Aug 21, 2026/))
    expect(box).toHaveTextContent('Latest upload: Aug 2026,')
    const pill = box.querySelector('.ds-pill')!
    expect(pill.textContent).toBe('Needs review')
    expect(pill.querySelector('.ds-pill__dot')).toBeTruthy()
    expect(calls).toContain(`/uploads?deal_slug=${DYNAMIC}`)
    expect(periodInput().value).toBe(NEXT)
    expect(box).toHaveTextContent('The collection period is set to Aug 2026, the month after the last published period.')
    // The file drop opens: deal and the suggested period are both in place.
    expect(screen.getByRole('button', { name: 'Drop the settlement report PDF here, or click to choose' }).getAttribute('aria-disabled')).toBeNull()
  })

  it('a deal with nothing published says so and leaves the period empty', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await pickDeal(STRIDE)
    const box = await standing()
    await waitFor(() => expect(box).toHaveTextContent('Nothing published yet.'))
    expect(box).toHaveTextContent('No uploads yet.')
    expect(box.querySelector('.ds-pill')).toBeNull()
    expect(periodInput().value).toBe('')
  })

  it('uploads exist but none is published: Nothing published yet, with the latest upload', async () => {
    mockApi.mockImplementation(fake({ 'GET /uploads': [WAITING] }))
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    const box = await standing()
    await waitFor(() => expect(box).toHaveTextContent('Nothing published yet.'))
    expect(box).toHaveTextContent('Latest upload: Aug 2026,')
    expect(periodInput().value).toBe('')
  })

  it('never overwrites a period the user typed before picking the deal', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await screen.findByLabelText(/^Deal/)
    fireEvent.change(periodInput(), { target: { value: '2026-05' } })
    await pickDeal(DYNAMIC)
    await waitFor(async () => expect(await standing()).toHaveTextContent(/Last published: Jul 2026/))
    expect(periodInput().value).toBe('2026-05')
    expect(screen.queryByText(/The collection period is set to/)).toBeNull()
  })

  it('never overwrites a period the user typed over the suggestion, also when the deal changes', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    await waitFor(() => expect(periodInput().value).toBe(NEXT))
    fireEvent.change(periodInput(), { target: { value: '2026-06' } })
    expect(screen.queryByText(/The collection period is set to/)).toBeNull()
    await pickDeal(STRIDE)
    await waitFor(async () => expect(await standing()).toHaveTextContent('Nothing published yet.'))
    expect(periodInput().value).toBe('2026-06')
    await pickDeal(DYNAMIC)
    await waitFor(async () => expect(await standing()).toHaveTextContent(/Last published: Jul 2026/))
    expect(periodInput().value).toBe('2026-06')
  })

  it('an untouched suggestion follows the deal: cleared for a deal with nothing published', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    await waitFor(() => expect(periodInput().value).toBe(NEXT))
    await pickDeal(STRIDE)
    await waitFor(() => expect(periodInput().value).toBe(''))
    expect(await standing()).toHaveTextContent('Nothing published yet.')
  })

  it('says so when the uploads cannot be loaded, and the form still works', async () => {
    mockApi.mockImplementation(fake({ 'GET /uploads': httpError(500, 'boom') }))
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    const box = await standing()
    await waitFor(() => expect(box).toHaveTextContent('The uploads for this deal could not be loaded'))
    expect(periodInput().value).toBe('')
    fireEvent.change(periodInput(), { target: { value: NEXT } })
    expect(screen.getByRole('button', { name: 'Drop the settlement report PDF here, or click to choose' }).getAttribute('aria-disabled')).toBeNull()
  })

  it('keeps the corrected re-issue hint: the suggested month is not published, the published month still offers the checkbox', async () => {
    mockApi.mockImplementation(fake())
    renderPage('/admin/uploads/new', route)
    await pickDeal(DYNAMIC)
    await waitFor(() => expect(periodInput().value).toBe(NEXT))
    await waitFor(() => expect(calls).toContain(`/uploads?deal_slug=${DYNAMIC}&collection_period=${NEXT}&status=published`))
    expect(screen.queryByRole('checkbox', { name: /corrected re-issue/ })).toBeNull()
    fireEvent.change(periodInput(), { target: { value: REF_PERIOD } })
    expect(await screen.findByRole('checkbox', { name: /This is a corrected re-issue/ })).toBeTruthy()
    expect(within(await standing()).queryByText(/The collection period is set to/)).toBeNull()
  })
})

describe('dealStanding', () => {
  it('picks the latest published period and the newest upload, for the one deal only', () => {
    const older = upload({ ...own, id: 'o', collection_period: addMonths(REF_PERIOD, -1), status: 'published', uploaded_at: '2026-07-20T14:00:00Z', published_at: '2026-07-21T15:00:00Z' })
    const other = upload({ id: 'x', status: 'published', collection_period: '2026-12', uploaded_at: '2026-12-20T00:00:00Z', published_at: '2026-12-21T00:00:00Z' })
    const s = dealStanding([older, other, PUBLISHED, WAITING], DYNAMIC)
    expect(s.lastPublished?.id).toBe(PUBLISHED.id)
    expect(s.latest?.id).toBe(WAITING.id)
  })

  it('a replaced publication loses to its re-issue for the same period', () => {
    const reissue = upload({ ...own, id: 'r', collection_period: REF_PERIOD, status: 'published', replaces_upload_id: PUBLISHED.id, uploaded_at: '2026-08-25T14:00:00Z', published_at: '2026-08-26T15:00:00Z' })
    const s = dealStanding([{ ...PUBLISHED, replaced_by_upload_id: 'r' }, reissue], DYNAMIC)
    expect(s.lastPublished?.id).toBe('r')
  })

  it('nothing for a deal without uploads', () => {
    expect(dealStanding([PUBLISHED], STRIDE)).toEqual({ lastPublished: undefined, latest: undefined })
  })
})
