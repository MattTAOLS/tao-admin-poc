// @vitest-environment jsdom
/// <reference types="node" />
/** Audit M20: the loss and ratio tables in Extracted values show the columns the report actually carries.
 * F-PIL: the recorded Moneda Aug 2026 extraction (fixtures/extraction-moneda.json). MOVE Trust: the real deal objects
 * in docs/dashboard-json (read as they are, no number changed), wrapped in an extraction envelope; the one deliberate
 * change for the Finloc case is a source entry for a loss row and a ratio row, so their page links can be checked. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import './helpers'
import { formatCurrency, formatPercent, formatPeriod } from '@/design/components'
import { ExtractedValues, OPENING_IS_PRIOR_CLOSING } from '../components/ExtractedValues'
import { LABELS, labelsFor } from '../lib/labels'
import type { EditState } from '../lib/edits'
import { count, money } from '../lib/format'
import { EditProvider, type EditMode, type EditTarget } from '../components/EditValue'
import { CommentsProvider } from '../components/Comments'
import type { Extraction, ThreadAnchor } from '../lib/types'
import { pointerLabel } from '../lib/corrections'
import monedaFx from './fixtures/extraction-moneda.json'

const DIR = resolve(__dirname, '../../../..', 'docs/dashboard-json')
const dealObject = (file: string) => JSON.parse(readFileSync(resolve(DIR, file), 'utf8')) as Record<string, unknown>
const DEAL_FILES = readdirSync(DIR).filter(f => f.endsWith('.dashboard.json') && !f.startsWith('program-'))

const LOSSES = 'Cumulative net losses by vintage'
const RATIOS = 'Ratio history'
const SRC = { bbox: null, pass: 1, confidence: 1 }

function moveExtraction(file: string, sources: Extraction['sources'] = {}): Extraction {
  return {
    id: 'ex-move', upload_id: 'up-move', deal: dealObject(file), sources,
    meta: { ...(monedaFx.meta as object), template_id: 'move-trust-settrep-v1', history: { carried: [], periods: [], extended_from: null } } as unknown as Extraction['meta'],
  }
}

function show(ex: Extraction, mode: EditMode = 'read', states: Map<string, EditState> = new Map()) {
  const onOpen = vi.fn(), onEdit = vi.fn<(t: EditTarget) => void>(), open = vi.fn<(a: ThreadAnchor) => void>()
  render(
    <EditProvider value={{ mode, states, onEdit }}>
      <CommentsProvider value={{ threads: [], enabled: true, open }}>
        <ExtractedValues ex={ex} onOpen={onOpen} />
      </CommentsProvider>
    </EditProvider>,
  )
  return { onOpen, onEdit, open }
}
// The Roll-forward has a second header row naming its income column group (IncomeGroup.test.tsx): column headers are
// the scope="col" cells, body rows the rows of tbody.
const headers = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('columnheader').filter(h => h.getAttribute('scope') === 'col').map(h => h.textContent)
const bodyRows = (name: string) => [...screen.getByRole('table', { name }).querySelectorAll('tbody tr')]
/** Data columns (all but Source and Comments) in which every cell is a dash. */
function emptyColumns(name: string): string[] {
  const hs = headers(name), rows = bodyRows(name)
  return hs.slice(0, -2).filter((_, i) => rows.every(r => (r.children[i].textContent ?? '').trim() === '—'))
}
/** Keys of a row list that hold a value in at least one row (nested objects are other tables' business). */
function valueKeys(rows: Record<string, unknown>[]): string[] {
  const keys = new Set<string>()
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (v != null && v !== '' && typeof v !== 'object') keys.add(k)
  return [...keys]
}

describe('Extracted values: loss and ratio tables follow the report layout (audit M20)', () => {
  it('MOVE Trust (Finloc): semi-annual loss periods and the loss ratio history, every column filled', () => {
    show(moveExtraction('move-trust-finloc-2000-inc.dashboard.json'))
    expect(headers(LOSSES)).toEqual(['Semi-annual period', 'Tranches', 'Period original balance', 'Period CNL', 'CNL ratio', 'Reported ratio', 'Limit', 'Within', 'Source', 'Comments'])
    expect(emptyColumns(LOSSES)).toEqual([])
    const first = bodyRows(LOSSES)[0]
    expect(first.textContent).toContain('1-F, 1-V, 2-F, 2-V, 3-F')
    expect(first.textContent).toContain(formatCurrency(44605824.53))  // period_original_balance
    expect(first.textContent).toContain(formatCurrency(237619.2))     // period_cumulative_net_losses
    expect(first.textContent).toContain(formatPercent(0.005327))      // cnl_ratio_pct, a fraction shown as a percentage
    expect(first.textContent).toContain(formatPercent(0.025))

    expect(headers(RATIOS)).toEqual(['Month', 'Delinquency', 'Loss ratio', 'ICR', 'Leverage', 'Total equity', 'Source', 'Comments'])
    expect(emptyColumns(RATIOS)).toEqual([])
    const jun = bodyRows(RATIOS).find(r => r.children[0].textContent === 'Jun-26')!
    expect(jun.textContent).toContain(formatPercent(0.1047))
    expect(jun.textContent).toContain(formatPercent(0.0022))          // loss_ratio_pct
    expect(jun.children[3].textContent).toBe('0.93x')             // interest_coverage_ratio
    expect(jun.children[4].textContent).toBe('8.91x')             // debt_equity_ratio
    expect(jun.textContent).toContain(formatCurrency(37820511))
  })

  it('MOVE Trust (Finloc): Edit, the source page link and Comment work on the new columns', async () => {
    const { onOpen, onEdit, open } = show(moveExtraction('move-trust-finloc-2000-inc.dashboard.json', {
      '/cnl_by_period/0/period_cumulative_net_losses': { ...SRC, page: 20, raw_text: '237,619.20' },
      '/ratio_history/12/loss_ratio_pct': { ...SRC, page: 21, raw_text: '0.22%' },
    } as unknown as Extraction['sources']), 'edit')
    const row = `${LOSSES}, semi-annual period 1`
    await userEvent.click(screen.getByRole('button', { name: `Edit ${row}, Period CNL` }))
    expect(onEdit).toHaveBeenCalledWith({ pointer: '/cnl_by_period/0/period_cumulative_net_losses', label: `${row}, Period CNL` })
    await userEvent.click(screen.getByRole('button', { name: `Edit ${row}, Period original balance` }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: '/cnl_by_period/0/period_original_balance', label: `${row}, Period original balance` })
    await userEvent.click(screen.getByRole('button', { name: `p. 20: ${row}, open source page` }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ page: 20, caption: row }))
    await userEvent.click(screen.getByRole('button', { name: `Comment on ${row}` }))
    expect(open).toHaveBeenCalledWith({ pointer: '/cnl_by_period/0' })

    await userEvent.click(screen.getByRole('button', { name: `Edit ${RATIOS}, Jun-26, Loss ratio` }))
    expect(onEdit).toHaveBeenLastCalledWith({ pointer: '/ratio_history/12/loss_ratio_pct', label: `${RATIOS}, Jun-26, Loss ratio` })
    await userEvent.click(screen.getByRole('button', { name: `p. 21: ${RATIOS}, Jun-26, open source page` }))
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ page: 21 }))
  })

  it('F-PIL (Moneda): the vintage table as before, and the monthly delinquency ratio the report also prints', () => {
    show(monedaFx as unknown as Extraction)
    expect(headers(LOSSES)).toEqual(['Vintage', 'Advances', 'Original NPV', 'Gross losses', 'Recoveries', 'Est. recoveries', 'CNL', 'CNL ratio', 'Limit', 'Within', 'Source', 'Comments'])
    expect(emptyColumns(LOSSES)).toEqual([])
    expect(headers(RATIOS)).toEqual(['Month', 'Delinquency', 'Monthly delinquency', 'Rolling 3-mo loss', 'Rolling 12-mo loss', 'ICR', 'Leverage', 'Total equity', 'Source', 'Comments'])
    expect(emptyColumns(RATIOS)).toEqual([])
    expect(emptyColumns('Roll-forward by month')).toEqual([])
  })

  it('names a MOVE Trust loss row by its annual or semi-annual period in edit and correction lists', () => {
    const finloc = dealObject('move-trust-finloc-2000-inc.dashboard.json'), tpine = dealObject('move-trust-tpine-leasing-capital-corporation.dashboard.json')
    expect(pointerLabel(finloc, '/cnl_by_period/1/period_cumulative_net_losses')).toBe('CNL semi-annual period 2 · period cumulative net losses')
    expect(pointerLabel(tpine, '/cnl_by_period/0/cumulative_net_losses')).toBe('CNL Nov 2020 - Oct 2021 · cumulative net losses')
    expect(pointerLabel(monedaFx.deal, '/ratio_history/0/delinquency_ratio_pct')).toBe('Ratio history Jul-25 · delinquency ratio %')
  })

  it.each(DEAL_FILES)('%s: every loss and ratio value has a column, and no column is all dashes', file => {
    const deal = dealObject(file)
    show(moveExtraction(file))
    for (const [name, key] of [[LOSSES, 'cnl_by_period'], [RATIOS, 'ratio_history']] as const) {
      const rows = (deal[key] ?? []) as Record<string, unknown>[]
      if (rows.length === 0) { expect(screen.queryByRole('table', { name })).toBeNull(); continue }
      // cnl_limit_is_exception is a yes/no flag, listed only when a row says yes.
      const expected = valueKeys(rows).filter(k => k !== 'cnl_limit_is_exception' || rows.some(r => r.cnl_limit_is_exception === true))
      expect(headers(name).length - 2, `${name}: one column per key in ${expected.join(', ')}`).toBe(expected.length)
      expect(emptyColumns(name)).toEqual([])
    }
    expect(emptyColumns('Roll-forward by month')).toEqual([])
    expect(emptyColumns('Aging')).toEqual([])
    cleanup()
  })
})

const ROLL = 'Roll-forward by month'
const FINLOC = 'move-trust-finloc-2000-inc.dashboard.json'
const DYNAMIC = 'move-trust-dynamic-capital.dashboard.json'
const section = (id: string) => document.getElementById(`rv-sec-${id}`)!.closest('section') as HTMLElement
const kvLabels = (id: string) => [...section(id).querySelectorAll('.rv-kv__label')].map(e => e.textContent)
const withLayout = (ex: Extraction, layout: string): Extraction => ({ ...ex, meta: { ...(ex.meta as object), layout } as Extraction['meta'] })
type HistRow = Record<string, unknown>

describe('Extracted values read like the SetRep (W2)', () => {
  // T-05: every roll-forward cell holds the value of the key its header names, row by row, on the real objects.
  it.each([FINLOC, 'f-pil-2-0-moneda-capital-corp.dashboard.json', DYNAMIC])('%s: each Roll-forward value sits under the header of its own key', file => {
    const ex = moveExtraction(file)
    show(ex)
    const keyOf = Object.fromEntries(Object.entries(labelsFor(ex).rollforward).map(([k, v]) => [v, k]))
    const hs = headers(ROLL).slice(0, -2) as string[]
    const hist = ex.deal.period_history as HistRow[]
    const trs = bodyRows(ROLL)
    expect(trs).toHaveLength(hist.length)
    for (const tr of trs) {
      const row = hist.find(r => formatPeriod(r.period as string) === tr.children[0].textContent)!
      expect(row, `row ${tr.children[0].textContent}`).toBeTruthy()
      hs.forEach((h, i) => {
        if (i === 0) return
        const key = keyOf[h]
        const want = key === 'closing_contracts' ? count(row[key]) : money(row[key])
        expect((tr.children[i].textContent ?? '').trim(), `${row.period} ${h} (${key})`).toBe(want)
      })
    }
    cleanup()
  })

  it('A2: a Roll-forward column with no non-zero value in any month is hidden and named under the table', () => {
    // Dynamic: charge_off is 0 in all four months; ineligible_buyback holds a value in one.
    show(moveExtraction(DYNAMIC))
    expect(headers(ROLL)).toEqual(['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Ineligible buyback', 'Closing', 'Contracts', 'Interest', 'Source', 'Comments'])
    expect(screen.getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: Charge-off')
  })

  it('A2: sourced zeros do not keep a column (Moneda, as extracted), and the note uses the name for the layout', () => {
    const ex = monedaFx as unknown as Extraction
    expect(ex.sources['/period_history/3/charge_off']).toBeTruthy()   // a sourced zero
    show(ex)
    expect(headers(ROLL)).toEqual(['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Closing', 'Contracts', 'Interest', 'Source', 'Comments'])
    expect(screen.getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV adjustment')
  })

  it('A2: a column absent or null in every month is hidden without a note; one non-zero month shows it', () => {
    // Deliberate change to Dynamic: charge_off set to null in every month.
    const deal = dealObject(DYNAMIC)
    deal.period_history = (deal.period_history as HistRow[]).map(r => ({ ...r, charge_off: null }))
    show({ ...moveExtraction(DYNAMIC), deal })
    expect(headers(ROLL)).not.toContain('Charge-off')
    expect(screen.queryByTestId('hidden-columns')).toBeNull()
    cleanup()
    // Finloc as it is: charge_off and adjustment_increase each hold a value in some month, so both show, zeros included.
    show(moveExtraction(FINLOC))
    expect(headers(ROLL)).toEqual(['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Charge-off', 'Upward adjustment', 'Closing', 'Contracts', 'Interest', 'Source', 'Comments'])
    expect(screen.queryByTestId('hidden-columns')).toBeNull()
  })

  it('A2: an edited cell keeps its column', () => {
    const ex = moveExtraction(DYNAMIC)
    const edit = { id: 'e1', pointer: '/period_history/3/charge_off', old_value: 0, new_value: 0, reason: 'checked on page 2', at: '2026-11-27T10:00:00Z', actor_role: 'tao_admin' }
    show(ex, 'read', new Map([[edit.pointer, { pointer: edit.pointer, original: 0, current: edit, chain: [edit] } as unknown as EditState]]))
    expect(headers(ROLL)).toContain('Charge-off')
  })

  it('T-05: the split adjustment columns take the printed column name of the layout; all names come from one map', () => {
    show(withLayout(moveExtraction(FINLOC), 'move-trust-settrep-multicurrency-v1'))
    expect(headers(ROLL)).toEqual(['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Adjustment to portfolio (−)', 'Adjustment to portfolio (+)', 'Closing', 'Contracts', 'Interest', 'Source', 'Comments'])
    expect(labelsFor(withLayout(moveExtraction(FINLOC), 'move-trust-servicer-report-v1'))).toBe(LABELS)
    expect(labelsFor(undefined)).toBe(LABELS)
  })

  it('A3: Contracts holds counts; Prior closing contracts is dropped when it equals Opening, with one line saying so', () => {
    // Moneda Aug 2026: opening 217, prior closing 217.
    show(monedaFx as unknown as Extraction)
    expect(kvLabels('contracts')).toEqual(['Opening', 'Closing', 'Change', 'Change %'])
    expect(within(section('contracts')).getByTestId('opening-is-prior').textContent).toBe(OPENING_IS_PRIOR_CLOSING)
    expect(OPENING_IS_PRIOR_CLOSING).toBe('Opening equals the prior month’s closing')
    // Prior closing balance is a balance: it is under Balances now.
    expect(kvLabels('balances')).toContain('Prior closing balance')
    expect(section('balances').textContent).toContain(formatCurrency(15792784.34))
    expect(section('contracts').textContent).not.toContain('Prior closing balance')
  })

  it('A3: Opening and Prior closing contracts both show when they differ', () => {
    // Dynamic Jul 2026: opening 617, prior closing 597.
    show(moveExtraction(DYNAMIC))
    expect(kvLabels('contracts')).toEqual(['Opening', 'Closing', 'Change', 'Change %', 'Prior closing contracts'])
    expect(section('contracts').textContent).toContain('617')
    expect(section('contracts').textContent).toContain('597')
    expect(screen.queryByTestId('opening-is-prior')).toBeNull()
  })

  it('A4: the covenant table has no Utilization column; facility utilization stays under Balances', () => {
    show(monedaFx as unknown as Extraction)
    expect(headers('Covenants')).toEqual(['Ref', 'Test', 'Kind', 'Value', 'Threshold', 'Status', 'Report says', 'Source', 'Comments'])
    expect(kvLabels('balances')).toContain('Utilization')
  })
})
