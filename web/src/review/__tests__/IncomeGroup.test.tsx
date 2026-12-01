// @vitest-environment jsdom
/** Tester decision 2: income in the Roll-forward as a second column group that is not part of the balance, and the
 * parts of Interest under Balances. Fixtures: fixtures/income-split.ts (the recorded Moneda extraction, an existing
 * Interest value split into parts that sum to it). */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, on, renderPage } from './helpers'
import { formatCurrency } from '@/design/components'
import { ExtractedValues } from '../components/ExtractedValues'
import { EditProvider, type EditMode, type EditTarget } from '../components/EditValue'
import { CommentsProvider } from '../components/Comments'
import ReportsLibraryPage from '../ReportsLibraryPage'
import { LABELS } from '../lib/labels'
import type { Extraction, ThreadAnchor, Upload } from '../lib/types'
import uploadFx from './fixtures/upload-moneda.json'
import monedaFx from './fixtures/extraction-moneda.json'
import deals from './fixtures/deals.json'
import programs from './fixtures/programs.json'
import { ALL_PERIODS, CURRENT, CURRENT_ROW, SPLITS, THREE_PARTS, splitExtraction } from './fixtures/income-split'

const TABLE = 'Roll-forward by month'
const GROUP = 'Income (not part of the balance)'
const NOTE = 'Months published before the split show one Interest figure, which can include prepayment penalties.'
const BALANCE = ['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Closing', 'Contracts']
const TAIL = ['Source', 'Comments']

function show(ex: Extraction, mode: EditMode = 'read') {
  const onOpen = vi.fn(), onEdit = vi.fn<(t: EditTarget) => void>(), open = vi.fn<(a: ThreadAnchor) => void>()
  render(
    <EditProvider value={{ mode, states: new Map(), onEdit }}>
      <CommentsProvider value={{ threads: [], enabled: true, open }}>
        <ExtractedValues ex={ex} onOpen={onOpen} />
      </CommentsProvider>
    </EditProvider>,
  )
  return { onOpen, onEdit }
}
const table = () => screen.getByRole('table', { name: TABLE })
const headRows = () => [...table().querySelectorAll('thead tr')]
/** The column headers (second header row). */
const headers = () => [...headRows()[1].children].map(h => h.textContent)
/** The "Not shown" line under the table. Moneda's charge-off column (a sourced zero, named NPV adjustment on this
 * layout) is always on it, so the line is present in every case here. */
const hiddenLine = () => screen.getByTestId('hidden-columns').textContent ?? ''
const group = () => within(table()).getByTestId('column-group') as HTMLTableCellElement
/** Body row of a month, as cell texts keyed by column header. */
function month(label: string): Record<string, string> {
  const row = [...table().querySelectorAll('tbody tr')].find(r => r.children[0].textContent === label)!
  return Object.fromEntries(headers().map((h, i) => [h, (row.children[i].textContent ?? '').trim()]))
}
/** The headers the group header spans, read from its position and colSpan. */
function spanned(): (string | null)[] {
  let at = 0
  for (const c of headRows()[0].children as unknown as HTMLTableCellElement[]) { if (c === group()) break; at += c.colSpan }
  return headers().slice(at, at + group().colSpan)
}

describe('Roll-forward: income column group (tester decision 2)', () => {
  it('every month has the split: Interest collections and Prepayment penalties, no earlier-reports column, no note', () => {
    show(splitExtraction(ALL_PERIODS))
    expect(headers()).toEqual([...BALANCE, 'Interest collections', 'Prepayment penalties', ...TAIL])
    expect(group().textContent).toBe(GROUP)
    expect(spanned()).toEqual(['Interest collections', 'Prepayment penalties'])
    const aug = month('Aug 2026'), may = month('May 2026')
    expect(aug['Interest collections']).toBe(formatCurrency(85000))
    expect(aug['Prepayment penalties']).toBe(formatCurrency(1704.51))
    expect(may['Interest collections']).toBe(formatCurrency(98000))
    expect(may['Prepayment penalties']).toBe(formatCurrency(1028.01))
    expect(screen.queryByTestId('income-note')).toBeNull()
    expect(hiddenLine()).not.toContain('Other interest')
    // The undivided figure is not repeated in the table.
    expect(table().textContent).not.toContain(formatCurrency(86704.51))
  })

  it('a visible rule on each side of the group, and the group follows Closing and Contracts', () => {
    show(splitExtraction(ALL_PERIODS))
    const cols = [...headRows()[1].children]
    const edged = cols.filter(c => c.classList.contains('ds-table__groupedge')).map(c => c.textContent)
    expect(edged).toEqual(['Interest collections', 'Source'])
    expect(group().classList.contains('ds-table__groupedge')).toBe(true)
    expect(group().getAttribute('scope')).toBe('colgroup')
    const body = [...table().querySelectorAll('tbody tr')][0]
    expect([...body.children].filter(c => c.classList.contains('ds-table__groupedge'))).toHaveLength(2)
    // Numbers stay right-aligned with tabular numerals.
    expect(body.children[headers().indexOf('Interest collections')].classList.contains('ds-num')).toBe(true)
  })

  it('mixed months: the split on the current month, Interest (earlier reports) on the others, and the note', () => {
    show(splitExtraction([CURRENT]))
    expect(headers()).toEqual([...BALANCE, 'Interest collections', 'Prepayment penalties', 'Interest (earlier reports)', ...TAIL])
    expect(spanned()).toEqual(['Interest collections', 'Prepayment penalties', 'Interest (earlier reports)'])
    const aug = month('Aug 2026'), jul = month('Jul 2026')
    expect(aug['Interest collections']).toBe(formatCurrency(85000))
    expect(aug['Prepayment penalties']).toBe(formatCurrency(1704.51))
    expect(aug['Interest (earlier reports)']).toBe('—')                   // a month with the split shows no single figure
    expect(jul['Interest (earlier reports)']).toBe(formatCurrency(91131.3))
    expect(jul['Interest collections']).toBe('—')
    expect(jul['Prepayment penalties']).toBe('—')
    expect(screen.getByTestId('income-note').textContent).toBe(NOTE)
  })

  it('no month has the split (an extraction from before the change): the group holds the single column Interest', () => {
    show(monedaFx as unknown as Extraction)
    expect(headers()).toEqual([...BALANCE, 'Interest', ...TAIL])
    expect(group().textContent).toBe(GROUP)
    expect(spanned()).toEqual(['Interest'])
    expect(month('Aug 2026').Interest).toBe(formatCurrency(86704.51))
    expect(month('May 2026').Interest).toBe(formatCurrency(99028.01))
    expect(screen.queryByTestId('income-note')).toBeNull()
  })

  it('Other interest: a column when a month holds an amount', () => {
    show(splitExtraction(ALL_PERIODS, THREE_PARTS))
    expect(headers()).toEqual([...BALANCE, 'Interest collections', 'Prepayment penalties', 'Other interest', ...TAIL])
    expect(spanned()).toEqual(['Interest collections', 'Prepayment penalties', 'Other interest'])
    const aug = month('Aug 2026')
    expect(aug['Interest collections']).toBe(formatCurrency(85000))
    expect(aug['Prepayment penalties']).toBe(formatCurrency(1000))
    expect(aug['Other interest']).toBe(formatCurrency(704.51))
    expect(month('Jul 2026')['Other interest']).toBe('—')
    expect(hiddenLine()).not.toContain('Other interest')
  })

  it('Other interest: hidden when every value is zero, and named in the Not shown line', () => {
    show(splitExtraction(ALL_PERIODS, { ...SPLITS[CURRENT], other_interest: 0 }))
    expect(headers()).toEqual([...BALANCE, 'Interest collections', 'Prepayment penalties', ...TAIL])
    expect(hiddenLine()).toBe('Not shown, no values in any month: NPV adjustment, Other interest')
  })

  it('Other interest: hidden and not named when no month carries the key or it is null', () => {
    show(splitExtraction(ALL_PERIODS, { ...SPLITS[CURRENT], other_interest: null }))
    expect(headers()).not.toContain('Other interest')
    expect(hiddenLine()).not.toContain('Other interest')
  })

  it('income cells are the usual value cells: Edit names the cell, the row keeps its source link', async () => {
    const { onEdit, onOpen } = show(splitExtraction([CURRENT]), 'edit')
    await userEvent.click(screen.getByRole('button', { name: `Edit ${TABLE}, Aug 2026, Interest collections` }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: `/period_history/${CURRENT_ROW}/interest_collections`, label: `${TABLE}, Aug 2026, Interest collections` })
    await userEvent.click(screen.getByRole('button', { name: `Edit ${TABLE}, Aug 2026, Prepayment penalties` }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: `/period_history/${CURRENT_ROW}/prepayment_penalties`, label: `${TABLE}, Aug 2026, Prepayment penalties` })
    await userEvent.click(screen.getByRole('button', { name: `Edit ${TABLE}, Jul 2026, Interest (earlier reports)` }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: '/period_history/2/interest', label: `${TABLE}, Jul 2026, Interest (earlier reports)` })
    // A month with the split offers no edit of the single figure in this table.
    expect(screen.queryByRole('button', { name: `Edit ${TABLE}, Aug 2026, Interest (earlier reports)` })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: `p. 2: ${TABLE}, Aug 2026, open source page` }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ page: 2, caption: `${TABLE}, Aug 2026` }))
  })

  it('every name comes from lib/labels.ts', () => {
    expect(LABELS.rollforward.income_group).toBe(GROUP)
    expect(LABELS.rollforward.interest_earlier_note).toBe(NOTE)
    expect([LABELS.rollforward.interest_collections, LABELS.rollforward.prepayment_penalties, LABELS.rollforward.other_interest,
      LABELS.rollforward.interest_earlier, LABELS.rollforward.interest])
      .toEqual(['Interest collections', 'Prepayment penalties', 'Other interest', 'Interest (earlier reports)', 'Interest'])
  })
})

describe('Balances, Tranche balance: Interest and its parts (tester decision 2)', () => {
  const kvRows = () => [...document.querySelectorAll('.rv-kv__row')].map(r => r.children[0].textContent)
  const part = (name: string) => screen.getAllByTestId('kv-part').find(r => r.children[0].textContent === name)!

  it('lists the parts under Interest, marked "as printed:", with their own values and source links', async () => {
    const { onEdit, onOpen } = show(splitExtraction([CURRENT], THREE_PARTS), 'edit')
    const names = kvRows()
    const at = names.indexOf('Interest')
    expect(names.slice(at, at + 5)).toEqual(['Interest', 'as printed: Interest collections', 'as printed: Prepayment penalties', 'as printed: Other interest', 'Closing'])
    expect(part('as printed: Interest collections').textContent).toContain(formatCurrency(85000))
    expect(part('as printed: Prepayment penalties').textContent).toContain(formatCurrency(1000))
    expect(part('as printed: Other interest').textContent).toContain(formatCurrency(704.51))
    expect(part('as printed: Interest collections').classList.contains('rv-kv__row--part')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Edit Tranche balance, Prepayment penalties' }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: '/tranche_balance/prepayment_penalties', label: 'Tranche balance, Prepayment penalties' })
    await userEvent.click(screen.getByRole('button', { name: 'p. 2: Tranche balance, Interest collections, open source page' }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ page: 2, caption: 'Tranche balance, Interest collections' }))
  })

  it('lists only the parts the extraction holds', () => {
    show(splitExtraction([CURRENT], { ...SPLITS[CURRENT], other_interest: null }))
    expect(screen.getAllByTestId('kv-part').map(r => r.children[0].textContent)).toEqual(['as printed: Interest collections', 'as printed: Prepayment penalties'])
  })

  it('an extraction from before the change shows Interest alone', () => {
    show(monedaFx as unknown as Extraction)
    expect(kvRows()).toContain('Interest')
    expect(screen.queryAllByTestId('kv-part')).toEqual([])
  })
})

describe('Correct a value: the income cells can be picked and found by name (tester decision 2)', () => {
  const pub = { ...(uploadFx as unknown as Upload), status: 'published', published_at: '2026-11-05T16:02:00+00:00', published_version: 1 } as Upload

  it('Correct… on an income cell picks it, and the search finds the cells by name', async () => {
    mockApi([
      on('GET', /^\/uploads\?status=published/, () => ({ body: [pub] })),
      on('GET', /^\/uploads\/[^/]+\/extraction/, () => ({ body: splitExtraction([CURRENT]) })),
      on('GET', /^\/uploads\/[^/]+\/(findings|edits|corrections)$/, () => ({ body: [] })),
      on('GET', /^\/master\/deals/, () => ({ body: deals })),
      on('GET', /^\/master\/programs/, () => ({ body: programs })),
    ])
    renderPage(<ReportsLibraryPage />)
    await userEvent.click(await screen.findByRole('button', { name: /^Correct a value of Moneda Capital Corp\./ }))
    const dlg = await screen.findByRole('dialog', { name: 'Correct a published value' })
    const panel = await within(dlg).findByTestId('pick-panel')
    const picked = () => within(within(dlg).getByRole('table', { name: 'Values to correct' })).getAllByRole('row').slice(1)

    // On the page: the Roll-forward cell and the Balances row.
    await userEvent.click(within(panel).getByRole('button', { name: `Correct ${TABLE}, Aug 2026, Interest collections` }))
    expect(picked()).toHaveLength(1)
    expect(picked()[0].getAttribute('data-pointer')).toBe(`/period_history/${CURRENT_ROW}/interest_collections`)
    expect(picked()[0].textContent).toContain('Roll-forward Aug 2026 · interest collections')
    expect(picked()[0].textContent).toContain(formatCurrency(85000))
    await userEvent.click(within(panel).getByRole('button', { name: 'Correct Tranche balance, Prepayment penalties' }))
    expect(picked().map(r => r.getAttribute('data-pointer'))).toEqual([`/period_history/${CURRENT_ROW}/interest_collections`, '/tranche_balance/prepayment_penalties'])

    // By name in the search field: the two cells not yet picked.
    const search = within(dlg).getByRole('searchbox', { name: /Add another value/ })
    await userEvent.click(search); await userEvent.paste('prepayment penalties')
    const hits = within(within(dlg).getByRole('list', { name: 'Matching values' })).getAllByRole('button')
    expect(hits.map(h => h.children[0].textContent)).toEqual(['Roll-forward Aug 2026 · prepayment penalties'])
    // The search also filters the report below to the matching cells.
    expect(within(panel).getByRole('button', { name: `Correct ${TABLE}, Aug 2026, Prepayment penalties` })).toBeTruthy()
    expect(within(panel).queryByRole('table', { name: 'Covenants' })).toBeNull()
    await userEvent.click(hits[0])
    expect(picked()).toHaveLength(3)
    expect(picked()[2].getAttribute('data-pointer')).toBe(`/period_history/${CURRENT_ROW}/prepayment_penalties`)

    await userEvent.click(search); await userEvent.paste('interest collections')
    expect(within(within(dlg).getByRole('list', { name: 'Matching values' })).getAllByRole('button').map(h => h.children[0].textContent))
      .toEqual(['Tranche balance · interest collections'])
  }, 120000)
})
