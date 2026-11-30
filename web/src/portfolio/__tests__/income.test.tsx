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
const BALANCE = ['Period', 'Opening', 'Principal', 'Prepayments', 'Losses', 'Charge-off', 'Closing tranche balance', 'Contracts']

describe('Balance history income group', () => {
  it('no row split: the group is the single column Interest', () => {
    const d = apiDeal(SPLIT_DEAL)
    const { table, heads, group, container } = show(d)
    expect(heads.slice(0, -1).map(h => h!.toLowerCase())).toEqual(BALANCE.map(h => h.toLowerCase()))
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
    expect(table.querySelectorAll('thead .pf-income-first')).toHaveLength(2)
    expect(table.querySelectorAll('tbody .pf-income-first')).toHaveLength(4)
    table.querySelectorAll('tbody td:not(:first-child)').forEach(td => expect(td.className).toContain('ds-num'))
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
