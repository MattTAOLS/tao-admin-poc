// @vitest-environment jsdom
/** Wave G: the Roll-forward's income group on the shared DataTable column-group feature, and the width of the row
 * tables (headers may wrap, tighter cells, the period column pinned). Fixtures: fixtures/income-split.ts. jsdom does
 * no layout, so the width itself is not measured here; the classes and the rules of review.css are. */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import './helpers'
import { ExtractedValues, GROUP_TESTID } from '../components/ExtractedValues'
import { EditProvider, type EditMode } from '../components/EditValue'
import { CommentsProvider } from '../components/Comments'
import type { Extraction } from '../lib/types'
import { ALL_PERIODS, splitExtraction } from './fixtures/income-split'

const TABLE = 'Roll-forward by month'
const GROUP = 'Income (not part of the balance)'
const css = readFileSync(resolve(process.cwd(), 'src/review/review.css'), 'utf8')

function show(ex: Extraction, mode: EditMode = 'read') {
  render(
    <EditProvider value={{ mode, states: new Map(), onEdit: vi.fn() }}>
      <CommentsProvider value={{ threads: [], enabled: true, open: vi.fn() }}>
        <ExtractedValues ex={ex} onOpen={vi.fn()} />
      </CommentsProvider>
    </EditProvider>,
  )
}
const table = () => screen.getByRole('table', { name: TABLE })
const headRows = () => [...table().querySelectorAll('thead tr')]
const group = () => within(table()).getByTestId('column-group') as HTMLTableCellElement

describe('Roll-forward: the income group is DataTable\'s column group', () => {
  it('one spanning header in a row above the column headers, the test id kept, the whole header sticky', () => {
    show(splitExtraction(ALL_PERIODS))
    expect(GROUP_TESTID).toBe('column-group')
    expect(table().classList.contains('ds-table--grouped')).toBe(true)
    expect(table().querySelector('thead')!.classList.contains('ds-table__head--sticky')).toBe(true)
    expect(headRows()).toHaveLength(2)
    expect(headRows()[0].classList.contains('ds-table__groups')).toBe(true)
    expect(group().tagName).toBe('TH')
    expect(group().getAttribute('scope')).toBe('colgroup')
    expect(group().classList.contains('ds-table__group')).toBe(true)
    expect(group().textContent).toBe(GROUP)
    expect(table().querySelectorAll('[data-testid="column-group"]')).toHaveLength(1)
    // Each income column header names the group header above it.
    const th = [...headRows()[1].children].find(h => h.textContent === 'Interest collections')!
    expect(th.getAttribute('headers')).toBe(group().id)
  })

  it('the test id is on the group header again after the table is drawn again', async () => {
    show(splitExtraction(ALL_PERIODS))
    await userEvent.click(screen.getByRole('button', { name: 'Contracts' }))
    expect(screen.queryByRole('table', { name: TABLE })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Trend' }))
    expect(group().textContent).toBe(GROUP)
  })

  it('a table with no group has one header row and no group header', () => {
    show(splitExtraction(ALL_PERIODS))
    const aging = screen.getByRole('table', { name: 'Aging' })
    expect(aging.querySelectorAll('thead tr')).toHaveLength(1)
    expect(within(aging).queryByTestId('column-group')).toBeNull()
  })
})

describe('row tables: width', () => {
  it('the period column is pinned on the tables by month, not on a table whose first column is text', () => {
    show(splitExtraction(ALL_PERIODS), 'edit')
    const wrapOf = (name: string) => (screen.getByRole('table', { name }).closest('.rv-rowtable') as HTMLElement).className
    for (const name of [TABLE, 'Aging', 'Ratio history']) expect(wrapOf(name), name).toBe('rv-scroll rv-rowtable rv-rowtable--pin')
    expect(wrapOf('Financial ratios')).toBe('rv-scroll rv-rowtable')
  })

  it('review.css: headers may wrap, the first column is sticky on the left, a number and its Edit control share a line', () => {
    const rule = (sel: string) => css.split(/\r?\n/).find(l => l.includes(sel + ' {')) ?? ''
    expect(rule('.rv-rowtable .ds-table th.ds-num')).toMatch(/white-space: normal/)
    expect(rule('.rv-rowtable .ds-table th.ds-num, .rv-rowtable .ds-table td')).toMatch(/padding-left: 6px; padding-right: 6px/)
    // Wave H: the cell control takes no width (drawn over the gap left of the number), the Source note and the group
    // heading wrap, and the grouped header sticks at the wrapper's top, not under the shell top bar's offset.
    expect(rule('.rv-rowtable .ds-table td .rv-ev:not(.rv-ev--edited) > .rv-ev__ctl')).toMatch(/position: absolute; right: 100%/)
    expect(rule('.rv-rowtable .ds-table td .rv-ev:not(.rv-ev--edited) .rv-ev__btn')).toMatch(/font-size: 0; width: 16px/)
    expect(rule('.rv-rowtable .ds-table td .rv-carried')).toMatch(/white-space: normal/)
    expect(rule('.rv-rowtable .ds-table th.ds-table__group')).toMatch(/white-space: normal/)
    expect(rule('.rv-scroll .ds-table--grouped .ds-table__head--sticky')).toMatch(/top: 0/)
    expect(rule('.rv-rowtable--pin .ds-table tbody tr.ds-row > td:first-child')).toMatch(/position: sticky; left: 0; background: var\(--card\)/)
    // The earlier fix stays: one line per number cell with its Edit control.
    expect(css).toContain('.ds-table td .rv-ev:not(.rv-ev--edited) { flex-wrap: nowrap; white-space: nowrap; }')
    // The hand-built grouped table's classes are gone, and the new rules use tokens only.
    expect(css).not.toContain('rv-colgroup')
    expect(css).not.toContain('rv-grouped')
    expect(css.split(/\r?\n/).filter(l => l.includes('.rv-rowtable')).join('\n')).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/)
  })
})
