// @vitest-environment jsdom
/// <reference types="node" />
/** Wave F, tester decision 1: the deal page takes its row and column names from the deal's labels
 * (PublishedDeal.labels). Fixtures: the real reference deals, with a `labels` map built from contracts/labels.json
 * the way the API builds it (every key; default, layout name, or the deal's own label). */
import '@/design/test-utils'
import { describe, it, expect } from 'vitest'
import { render, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DealView } from '../DealPage'
import { CorrectionsTable, correctionLabel } from '../Corrections'
import { LABEL_DEFAULTS, LABEL_KEYS, dealLabel, nameFor } from '../labels'
import { apiCorrectedDeal, apiDeal, apiSplitDeal, deals, SPLIT_DEAL } from './fixtures'
import type { Deal } from '../types'

type Entry = { key: string; default: string; layouts?: Record<string, string> }
const catalogue = JSON.parse(readFileSync(resolve(__dirname, '../../../../contracts/labels.json'), 'utf8')) as { keys: Entry[] }

/** The `effective` map the API returns: layout name where the catalogue has one, else default; then the deal's own. */
function effective(layout: string | null, own: Record<string, string> = {}): Record<string, string> {
  return { ...Object.fromEntries(catalogue.keys.map(k => [k.key, (layout && k.layouts?.[layout]) || k.default])), ...own }
}
const html = (d: Deal) => render(<MemoryRouter><DealView d={d} /></MemoryRouter>).container.innerHTML
const show = (d: Deal) => {
  const { container } = render(<MemoryRouter><DealView d={d} /></MemoryRouter>)
  const heads = (sel: string) => [...container.querySelectorAll(`${sel} thead tr:last-child th`)].map(th => th.textContent)
  const terms = [...container.querySelectorAll('dl.pf-dl dt')].map(dt => dt.textContent)
  return { container, heads, terms, history: heads('.pf-ptable table') }
}
// useId values differ between two renders of the same tree; they carry no name.
const stable = (s: string) => s.replace(/(id|for|aria-labelledby|aria-controls|aria-describedby|headers)="[^"]*"/g, '')

describe('label mapping table', () => {
  it('every mapped element points at a key of contracts/labels.json', () => {
    const keys = new Set(catalogue.keys.map(k => k.key))
    expect(Object.values(LABEL_KEYS).filter(k => !keys.has(k))).toEqual([])
  })
  it('defaults are read from contracts/labels.json', () => {
    expect(Object.keys(LABEL_DEFAULTS)).toHaveLength(catalogue.keys.length)
    expect(LABEL_DEFAULTS['rollforward.charge_off']).toBe('Charge-off')
  })
  it('a name is taken only when it differs from the default', () => {
    expect(nameFor(undefined, 'tranche_balance.closing', 'Closing tranche balance')).toBe('Closing tranche balance')
    expect(nameFor(null, 'tranche_balance.closing', 'Closing tranche balance')).toBe('Closing tranche balance')
    expect(nameFor(effective(null), 'tranche_balance.closing', 'Closing tranche balance')).toBe('Closing tranche balance')
    expect(nameFor(effective(null, { 'balances.closing': 'Closing pool' }), 'tranche_balance.closing', 'Closing tranche balance')).toBe('Closing pool')
    expect(nameFor({ 'balances.closing': '  ' }, 'tranche_balance.closing', 'Closing tranche balance')).toBe('Closing tranche balance')
    expect(dealLabel(effective(null, { 'balances.closing': 'X' }), 'no.such_element')).toBeUndefined()
  })
})

describe('deal page without labels, or with default names only, is unchanged', () => {
  for (const slug of Object.keys(deals)) {
    it(slug, () => {
      const plain = stable(html(deals[slug]))
      expect(stable(html({ ...deals[slug], labels: effective(null) }))).toBe(plain)
      expect(stable(html({ ...deals[slug], labels: null }))).toBe(plain)
    })
  }
  it('default names keep the page wording where it says more than the default', () => {
    const { history, terms } = show({ ...apiDeal(SPLIT_DEAL), labels: effective(null) })
    expect(history).toContain('Closing')
    expect(history).toContain('Prepayments')
    expect(terms).toContain('Opening tranche balance')
    expect(terms).toContain('Closing tranche balance')
    expect(terms).toContain('Losses')
    expect(terms).toContain('Interest collected')
  })
})

describe('layout names', () => {
  it('the layout name replaces Charge-off in Balance history and in the Balances card', () => {
    // Meridian OneCap carries the charge-off line in both places (tranche_balance.charge_off and period_history).
    const d = { ...apiDeal('move-trust-meridian-onecap-lp'), labels: effective('move-trust-settrep-standard-v1') }
    const { history, terms, container } = show(d)
    expect(history).toContain('NBV adjustment (−)')
    expect(history).not.toContain('Charge-off')
    expect(terms).toContain('NBV adjustment (−)')
    expect(terms).not.toContain('Charge-off')
    // Everything else keeps the page wording, and the number under the renamed row is the same field.
    expect(history).toContain('Closing')
    expect(container.querySelector('[data-field="tranche_balance.charge_off"]')).not.toBeNull()
  })
  it('a layout without a name for a key leaves the page wording', () => {
    // Meridian OneCap again: its charge-off values are not zero, so the column is on the page.
    const d = { ...apiDeal('move-trust-meridian-onecap-lp'), labels: effective('some-other-layout') }
    expect(show(d).history).toContain('Charge-off')
    // Dynamic Capital carries the line as zero in every month: no column to name.
    expect(show({ ...apiDeal(SPLIT_DEAL), labels: effective('some-other-layout') }).history).not.toContain('Charge-off')
  })
})

describe("a deal's own labels", () => {
  const own = {
    'rollforward.closing_balance': 'Closing pool balance',
    'rollforward.interest_collections': 'Finance income',
    'balances.principal_prepayments': 'Early payouts',
    'balances.closing': 'Pool balance at close',
    'contracts.closing': 'Leases at close',
    'aging.days_31_60': '31 to 60 days past due',
    'losses.cnl_ratio_pct': 'Net loss ratio',
    'covenants.description': 'Requirement',
    'ratios.label': 'Measure',
  }
  it('replace a Balance history column, Balances rows and other table columns; the numbers stay', () => {
    const base = apiSplitDeal([0, 1, 2, 3])
    const d = { ...base, labels: effective('move-trust-settrep-standard-v1', own) }
    const { history, terms, container } = show(d)
    expect(history).toContain('Closing pool balance')
    expect(history).not.toContain('Closing')
    expect(history).toContain('Finance income')
    expect(history).not.toContain('Interest collections')
    expect(terms).toContain('Early payouts')
    expect(terms).not.toContain('Prepayments')
    expect(terms).toContain('Pool balance at close')
    expect(terms).toContain('Leases at close')
    const allHeads = [...container.querySelectorAll('thead th')].map(th => th.textContent)
    for (const name of ['31 to 60 days past due', 'Net loss ratio', 'Requirement', 'Measure']) expect(allHeads).toContain(name)
    // Same fields, same text in every number cell as the page without labels.
    const nums = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-field]')].map(el => `${el.dataset.field}=${el.textContent}`)
    const plain = render(<MemoryRouter><DealView d={base} /></MemoryRouter>).container
    expect(nums(container)).toEqual(nums(plain))
  })
  it('the earlier-reports column keeps its note beside the renamed Interest', () => {
    const d = { ...apiSplitDeal([2, 3]), labels: effective(null, { 'rollforward.interest': 'Yield' }) }
    expect(show(d).history).toContain('Yield (earlier reports)')
  })
  it('the ratio history series takes its name', () => {
    const base = apiDeal(SPLIT_DEAL)
    const key = Object.keys(base.ratio_history[0]).find(k => k !== 'month' && LABEL_KEYS[`ratio_history.${k}`])!
    const d = { ...base, labels: effective(null, { [`ratio_history.${key}`]: 'Arrears measure' }) }
    const { container } = show(d)
    expect([...container.querySelectorAll('.pf-chart option')].map(o => o.textContent)).toContain('Arrears measure')
  })
})

describe('Data corrections naming', () => {
  const labels = effective('move-trust-settrep-standard-v1', { 'balances.recoveries': 'Recovered amounts', 'rollforward.closing_balance': 'Closing pool balance' })
  it('the field part takes the deal name; without one it reads as before', () => {
    expect(correctionLabel({ record: 'period_history', field: '3/charge_off' }, labels)).toBe('Balance history · NBV adjustment (−)')
    expect(correctionLabel({ record: 'tranche_balance', field: 'charge_off' }, labels)).toBe('Balance · NBV adjustment (−)')
    expect(correctionLabel({ record: 'period_history', field: '3/closing_balance' }, labels)).toBe('Balance history · Closing pool balance')
    expect(correctionLabel({ record: 'tranche_balance', field: 'recoveries' }, labels)).toBe('Balance · Recovered amounts')
    // Default name: the page's own wording. Unknown field: as before.
    expect(correctionLabel({ record: 'tranche_balance', field: 'closing' }, labels)).toBe('Balance · Closing')
    expect(correctionLabel({ record: 'period_history', field: '3/principal_prepayments' }, labels)).toBe('Balance history · Prepayments')
    expect(correctionLabel({ record: 'something_new', field: 'odd_field' }, labels)).toBe('Something new · Odd field')
    expect(correctionLabel({ record: 'period_history', field: '3/charge_off' })).toBe('Balance history · Charge-off')
  })
  it('the table shows the deal name and leaves the stored correction alone', () => {
    const d = apiCorrectedDeal()
    const rows = d.data_corrections!
    const before = JSON.stringify(rows)
    const manual = rows.find(c => c.record === 'tranche_balance' && c.field === 'recoveries')
    expect(manual).toBeDefined()
    const { container } = render(<MemoryRouter><CorrectionsTable rows={rows} labels={labels} /></MemoryRouter>)
    expect(within(container).getByText(/Balance · Recovered amounts/)).toBeTruthy()
    expect(container.textContent).not.toContain('Balance · Recoveries')
    expect(JSON.stringify(rows)).toBe(before)
  })
})
