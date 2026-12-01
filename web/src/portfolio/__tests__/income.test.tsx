// @vitest-environment jsdom
/** Wave F, tester decision 2: partners see the income group. Balance history and the Balances card with every row
 * split, some rows split, and none. Fixtures: the real Dynamic Capital object with `interest` split into parts. */
import '@/design/test-utils'
import { describe, it, expect } from 'vitest'
import { render, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DealView, EARLIER_NOTE, INCOME_GROUP } from '../DealPage'
import { correctionLabel } from '../Corrections'
import { parseNum } from '../Num'
import { apiDeal, apiSplitDeal, at, SPLIT_DEAL } from './fixtures'
import type { Deal } from '../types'

const show = (d: Deal) => {
  const { container } = render(<MemoryRouter><DealView d={d} /></MemoryRouter>)
  const table = container.querySelector<HTMLElement>('.pf-ptable table')!
  const heads = [...table.querySelectorAll('thead tr:last-child th')].map(th => th.textContent)
  const group = table.querySelector<HTMLTableCellElement>('thead tr:first-child th')!
  return { container, table, heads, group }
}
const field = (root: HTMLElement, path: string) => root.querySelector<HTMLElement>(`[data-field="${path}"]`)
const shown = (root: HTMLElement, path: string) => parseNum(field(root, path)!.textContent!, 'money')
// Charge-off sits between Losses and Closing only when a row holds a non-zero value.
const balanceHeads = (d: Deal) => ['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', ...(d.period_history.some(r => typeof r.charge_off === 'number' && r.charge_off !== 0) ? ['Charge-off'] : []), 'Closing', 'Contracts']

describe('Balance history income group', () => {
  it('no row split: the group is the single column Interest', () => {
    const d = apiDeal(SPLIT_DEAL)
    const { table, heads, group, container } = show(d)
    expect(heads.slice(0, -1)).toEqual(balanceHeads(d))
    expect(heads.at(-1)).toBe('Interest')
    expect(group.textContent).toBe(INCOME_GROUP)
    expect(group.colSpan).toBe(1)
    d.period_history.forEach((r, i) => expect(shown(table, `period_history.${i}.interest`)).toBeCloseTo(r.interest, 0))
    expect(container.textContent).not.toContain(EARLIER_NOTE)
    expect(table.querySelector('[data-field$="interest_collections"]')).toBeNull()
  })

  it('every row split: two parts, no Other interest, no earlier column, no note', () => {
    const d = apiSplitDeal([0, 1, 2, 3])
    const { table, heads, group, container } = show(d)
    expect(heads.slice(-2)).toEqual(['Interest collections', 'Prepayment penalties'])
    expect(heads).not.toContain('Interest')
    expect(heads).not.toContain('Other interest')
    expect(heads).not.toContain('Interest (earlier reports)')
    expect(group.colSpan).toBe(2)
    d.period_history.forEach((_, i) => {
      for (const k of ['interest_collections', 'prepayment_penalties']) expect(shown(table, `period_history.${i}.${k}`)).toBeCloseTo(at(d, `period_history.${i}.${k}`) as number, 0)
      expect(field(table, `period_history.${i}.interest`)).toBeNull()
    })
    expect(container.textContent).not.toContain(EARLIER_NOTE)
  })

  it('mixed: earlier rows show Interest only under "Interest (earlier reports)", with the note', () => {
    const d = apiSplitDeal([2, 3])
    const { table, heads, group, container } = show(d)
    expect(heads.slice(-3)).toEqual(['Interest collections', 'Prepayment penalties', 'Interest (earlier reports)'])
    expect(group.colSpan).toBe(3)
    for (const i of [0, 1]) {
      expect(shown(table, `period_history.${i}.interest`)).toBeCloseTo(d.period_history[i].interest, 0)
      expect(field(table, `period_history.${i}.interest_collections`)).toBeNull()
      expect(field(table, `period_history.${i}.prepayment_penalties`)).toBeNull()
    }
    for (const i of [2, 3]) {
      expect(field(table, `period_history.${i}.interest`)).toBeNull()
      expect(shown(table, `period_history.${i}.prepayment_penalties`)).toBeCloseTo(d.period_history[i].prepayment_penalties as number, 0)
    }
    // Newest first: the two split months, then the two earlier ones; an absent figure is a dash.
    const rows = [...table.querySelectorAll('tbody tr')]
    expect(rows[0].lastElementChild!.textContent).toBe('—')
    expect(rows[3].lastElementChild!.textContent).not.toBe('—')
    expect(rows[3].children[rows[3].children.length - 2].textContent).toBe('—')
    expect(within(container).getByRole('note').textContent).toBe(EARLIER_NOTE)
  })

  it('Other interest: hidden when every value is zero, shown when one is not', () => {
    expect(show(apiSplitDeal([0, 1, 2, 3], 0)).heads).not.toContain('Other interest')
    const d = apiSplitDeal([0, 1, 2, 3], 1250.4)
    const { table, heads, group } = show(d)
    expect(heads.slice(-3)).toEqual(['Interest collections', 'Prepayment penalties', 'Other interest'])
    expect(group.colSpan).toBe(3)
    expect(shown(table, 'period_history.3.other_interest')).toBeCloseTo(1250.4, 0)
  })

  it('the income group starts at a separator, on the header and on every row; numbers are right-aligned', () => {
    const { table } = show(apiSplitDeal([2, 3]))
    expect(table.querySelectorAll('thead .ds-table__groupedge')).toHaveLength(2)
    expect(table.querySelectorAll('tbody .ds-table__groupedge')).toHaveLength(4)
    table.querySelectorAll('tbody td:not(:first-child)').forEach(td => expect(td.className).toContain('ds-num'))
  })

  it('the table is the shared DataTable: one spanning group header over the income columns, sticky head, compact', () => {
    const { table, group, container } = show(apiSplitDeal([2, 3]))
    expect(table.className).toContain('ds-table--grouped')
    expect(table.className).toContain('ds-table--compact')
    expect(table.querySelector('thead')!.className).toContain('ds-table__head--sticky')
    expect(table.querySelectorAll('thead tr')).toHaveLength(2)
    expect(table.querySelectorAll('thead th[scope="colgroup"]')).toHaveLength(1)
    expect(group.className).toContain('ds-table__group')
    expect(group.getAttribute('scope')).toBe('colgroup')
    // Every income column header points at the group header; no balance column does.
    const cols = [...table.querySelectorAll('thead tr:last-child th')]
    expect(cols.slice(-3).map(th => th.getAttribute('headers'))).toEqual([group.id, group.id, group.id])
    cols.slice(0, -3).forEach(th => expect(th.getAttribute('headers')).toBeNull())
    // The hand-built markup is gone.
    expect(container.querySelector('.pf-grouphead, .pf-income-first')).toBeNull()
  })

  it('the region is named Balance history, once', () => {
    const { container } = show(apiSplitDeal([2, 3]))
    expect(within(container).getAllByRole('region', { name: /Balance history/ })).toHaveLength(1)
    expect(within(container).getByRole('region', { name: 'Balance history' }).querySelector('table')).not.toBeNull()
  })

  it('Charge-off: hidden when no row has a non-zero value (zero and null included), shown when one has', () => {
    const base = apiSplitDeal([0, 1, 2, 3])
    const withCO = (v: (number | null)[]): Deal => ({ ...base, period_history: base.period_history.map((r, i) => ({ ...r, charge_off: v[i] })) })
    const zero = show(withCO([0, 0, null, 0]))
    expect(zero.heads).not.toContain('Charge-off')
    expect(zero.table.querySelector('[data-field$=".charge_off"]')).toBeNull()
    expect(zero.heads.slice(0, 7)).toEqual(['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Closing', 'Contracts'])
    const one = show(withCO([0, 0, 1500, 0]))
    expect(one.heads.slice(4, 7)).toEqual(['Losses', 'Charge-off', 'Closing'])
    expect(shown(one.table, 'period_history.2.charge_off')).toBe(1500)
    expect(shown(one.table, 'period_history.0.charge_off')).toBe(0)
  })

  it('data-field attributes are as before: one per number, indexed by the position in period_history', () => {
    const d = apiSplitDeal([2, 3])
    const { table } = show(d)
    const keys = (i: number) => ['opening_balance', 'principal', 'principal_prepayments', 'losses', 'closing_balance', 'closing_contracts',
      ...(i >= 2 ? ['interest_collections', 'prepayment_penalties'] : ['interest'])]
    const expected = d.period_history.flatMap((_, i) => keys(i).map(k => `period_history.${i}.${k}`))
    const got = [...table.querySelectorAll('[data-field]')].map(e => e.getAttribute('data-field')!).filter(f => !f.endsWith('.charge_off'))
    expect([...got].sort()).toEqual([...expected].sort())
    table.querySelectorAll('[data-field]').forEach(e => expect(e.className).toContain('pf-num'))
    expect(field(table, 'period_history.3.closing_contracts')!.getAttribute('data-kind')).toBe('count')
    expect(field(table, 'period_history.3.closing_balance')!.getAttribute('data-kind')).toBe('money')
    // Newest first: the first body row is the last record.
    expect(table.querySelector('tbody tr [data-field]')!.getAttribute('data-field')).toBe(`period_history.${d.period_history.length - 1}.opening_balance`)
  })

  it('the fixture is the real object: the parts sum to the published interest, which is unchanged', () => {
    const real = apiDeal(SPLIT_DEAL), d = apiSplitDeal([0, 1, 2, 3], 1250.4)
    d.period_history.forEach((r, i) => {
      expect(r.interest).toBe(real.period_history[i].interest)
      expect((r.interest_collections as number) + (r.prepayment_penalties as number) + (r.other_interest as number)).toBeCloseTo(r.interest, 2)
    })
  })
})

describe('Balances card income parts', () => {
  const card = (c: HTMLElement) => [...c.querySelectorAll('.pf-dl dt')].map(dt => dt.textContent)
  it('no split: Interest collected alone', () => {
    const { container } = show(apiDeal(SPLIT_DEAL))
    expect(card(container)).toContain('Interest collected')
    expect(container.querySelector('.pf-part')).toBeNull()
  })
  it('split: the parts sit under Interest collected, marked as parts', () => {
    const d = apiSplitDeal([3])
    const { container } = show(d)
    const dts = card(container), n = dts.indexOf('Interest collected')
    expect(dts.slice(n + 1, n + 4)).toEqual(['Interest collections', 'Prepayment penalties', 'Recoveries'])
    expect(container.querySelectorAll('dt.pf-part')).toHaveLength(2)
    expect(shown(container, 'tranche_balance.interest')).toBeCloseTo(d.tranche_balance.interest, 0)
    expect(shown(container, 'tranche_balance.prepayment_penalties')).toBeCloseTo(d.tranche_balance.prepayment_penalties as number, 0)
    expect(shown(container, 'tranche_balance.interest_collections')).toBeCloseTo(d.tranche_balance.interest_collections as number, 0)
  })
  it('Other interest is a part only when it is not zero', () => {
    expect(card(show(apiSplitDeal([3], 0)).container)).not.toContain('Other interest')
    const { container } = show(apiSplitDeal([3], 1250.4))
    expect(card(container)).toContain('Other interest')
    expect(shown(container, 'tranche_balance.other_interest')).toBeCloseTo(1250.4, 0)
  })
})

describe('corrections name the new fields', () => {
  it('labels', () => {
    expect(correctionLabel({ record: 'period_history', field: '3/prepayment_penalties' })).toBe('Balance history · Prepayment penalties')
    expect(correctionLabel({ record: 'tranche_balance', field: 'interest_collections' })).toBe('Balance · Interest collections')
    expect(correctionLabel({ record: 'period_history', field: '0/other_interest' })).toBe('Balance history · Other interest')
  })
})
