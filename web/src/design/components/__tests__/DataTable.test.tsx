// @vitest-environment jsdom
/// <reference types="node" />
import '../../test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { DataTable, type Column } from '..'

type Row = { id: string; deal: string; balance: number }
const rows: Row[] = [
  { id: 'a', deal: 'Moneda', balance: 300 },
  { id: 'b', deal: 'F-PIL', balance: 100 },
  { id: 'c', deal: 'Atlas', balance: 200 },
]
const cols: Column<Row>[] = [
  { key: 'deal', header: 'Deal', emphasis: true, sortValue: r => r.deal },
  { key: 'balance', header: 'Balance', numeric: true, render: r => r.balance.toFixed(2), sortValue: r => r.balance, footer: '600.00' },
]
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

describe('DataTable', () => {
  it('right-aligns numeric columns in header, body and footer', () => {
    const { container } = render(<DataTable columns={cols} rows={rows} rowKey={r => r.id} caption="Deals" />)
    const ths = container.querySelectorAll('th')
    expect(ths[1].className).toContain('ds-num')
    expect(container.querySelector('tbody td.ds-num')!.textContent).toBe('300.00')
    expect(container.querySelector('tfoot td.ds-num')!.textContent).toBe('600.00')
    expect(screen.getByText('Deals').tagName).toBe('CAPTION')
  })

  it('sorts asc, desc, then back to original order with aria-sort', async () => {
    render(<DataTable columns={cols} rows={rows} rowKey={r => r.id} />)
    const btn = screen.getByRole('button', { name: /Balance/ })
    await userEvent.click(btn)
    expect(bodyRows().map(r => r.textContent)).toEqual(['F-PIL100.00', 'Atlas200.00', 'Moneda300.00'])
    expect(btn.closest('th')!.getAttribute('aria-sort')).toBe('ascending')
    await userEvent.click(btn)
    expect(bodyRows()[0].textContent).toBe('Moneda300.00')
    expect(btn.closest('th')!.getAttribute('aria-sort')).toBe('descending')
    await userEvent.click(btn)
    expect(bodyRows()[0].textContent).toBe('Moneda300.00')
    expect(btn.closest('th')!.getAttribute('aria-sort')).toBe('none')
  })

  it('shows an empty state', () => {
    render(<DataTable columns={cols} rows={[]} rowKey={r => r.id} empty={{ title: 'No uploads yet', message: 'Upload a SetRep to start.' }} />)
    expect(screen.getByText('No uploads yet')).toBeTruthy()
    expect(screen.getByText('Upload a SetRep to start.')).toBeTruthy()
  })

  it('shows skeleton rows while loading, not data', () => {
    const { container } = render(<DataTable columns={cols} rows={rows} rowKey={r => r.id} loading skeletonRows={4} />)
    expect(container.querySelectorAll('tr.ds-table__skel').length).toBe(4)
    expect(screen.queryByText('Moneda')).toBeNull()
    expect(container.firstElementChild!.getAttribute('aria-busy')).toBe('true')
  })

  it('expands and collapses a row from the keyboard', async () => {
    render(<DataTable columns={cols} rows={rows} rowKey={r => r.id} rowLabel={r => r.deal} renderExpanded={r => r.id === 'b' ? null : <p>Detail for {r.deal}</p>} />)
    expect(screen.queryByRole('button', { name: 'Expand F-PIL' })).toBeNull() // no detail, no button
    const exp = screen.getByRole('button', { name: 'Expand Moneda' })
    exp.focus(); await userEvent.keyboard('{Enter}')
    expect(screen.getByText('Detail for Moneda')).toBeTruthy()
    const col = screen.getByRole('button', { name: 'Collapse Moneda' })
    expect(col.getAttribute('aria-expanded')).toBe('true')
    await userEvent.keyboard(' ')
    expect(screen.queryByText('Detail for Moneda')).toBeNull()
  })

  it('supports controlled Expand all / Collapse all', async () => {
    function Harness() {
      const [keys, setKeys] = useState<Set<string>>(new Set())
      return (<>
        <button onClick={() => setKeys(new Set(rows.map(r => r.id)))}>Expand all</button>
        <button onClick={() => setKeys(new Set())}>Collapse all</button>
        <DataTable columns={cols} rows={rows} rowKey={r => r.id} renderExpanded={r => <p>D-{r.id}</p>} expandedKeys={keys} onExpandedChange={setKeys} />
      </>)
    }
    render(<Harness />)
    await userEvent.click(screen.getByText('Expand all'))
    expect(screen.getAllByText(/^D-/).length).toBe(3)
    await userEvent.click(screen.getByText('Collapse all'))
    expect(screen.queryAllByText(/^D-/).length).toBe(0)
  })

  it('activates rows with click and Enter when onRowClick is set', async () => {
    const onRowClick = vi.fn()
    render(<DataTable columns={cols} rows={rows} rowKey={r => r.id} onRowClick={onRowClick} />)
    const first = bodyRows()[0]
    expect(first.getAttribute('tabindex')).toBe('0')
    await userEvent.click(first)
    first.focus(); await userEvent.keyboard('{Enter}')
    expect(onRowClick).toHaveBeenCalledTimes(2)
    expect(onRowClick.mock.calls[0][0]).toBe(rows[0])
  })
})

describe('DataTable column groups', () => {
  type P = { id: string; period: string; opening: number; closing: number; interest: number; penalties: number; contracts: number }
  const prows: P[] = [{ id: 'a', period: '2026-08', opening: 100, closing: 90, interest: 5, penalties: 1, contracts: 7 }]
  const GROUP = 'Income (not part of the balance)'
  const pcols: Column<P>[] = [
    { key: 'period', header: 'Period', emphasis: true },
    { key: 'opening', header: 'Opening', numeric: true },
    { key: 'closing', header: 'Closing', numeric: true, footer: '90' },
    { key: 'interest', header: 'Interest', numeric: true, group: GROUP, footer: '5' },
    { key: 'penalties', header: 'Penalties', numeric: true, group: GROUP },
    { key: 'contracts', header: 'Contracts', numeric: true },
  ]

  it('adds a header row with one spanning colgroup header, empty cells elsewhere', () => {
    const { container } = render(<DataTable columns={pcols} rows={prows} rowKey={r => r.id} caption="Balance history" />)
    const headRows = container.querySelectorAll('thead tr')
    expect(headRows).toHaveLength(2)
    expect(headRows[0].className).toBe('ds-table__groups')
    const top = Array.from(headRows[0].children)
    expect(top.map(c => `${c.tagName}:${(c as HTMLTableCellElement).colSpan}:${c.textContent}`)).toEqual(['TD:3:', `TH:2:${GROUP}`, 'TD:1:'])
    expect(top[1].getAttribute('scope')).toBe('colgroup')
    // the normal header row is still one th per column
    expect(Array.from(headRows[1].children).map(c => c.textContent)).toEqual(['Period', 'Opening', 'Closing', 'Interest', 'Penalties', 'Contracts'])
  })

  it('member column headers reference the group header by id; other headers carry no headers attribute', () => {
    const { container } = render(<DataTable columns={pcols} rows={prows} rowKey={r => r.id} />)
    const group = container.querySelector('th[scope="colgroup"]')!
    expect(group.id).toBeTruthy()
    const ths = container.querySelectorAll('thead tr:last-child th')
    expect(ths[3].getAttribute('headers')).toBe(group.id)
    expect(ths[4].getAttribute('headers')).toBe(group.id)
    expect([0, 1, 2, 5].every(n => !ths[n].hasAttribute('headers'))).toBe(true)
  })

  it('two tables on one page get different group ids', () => {
    const { container } = render(<><DataTable columns={pcols} rows={prows} rowKey={r => r.id} /><DataTable columns={pcols} rows={prows} rowKey={r => r.id} /></>)
    const ids = Array.from(container.querySelectorAll('th[scope="colgroup"]')).map(t => t.id)
    expect(new Set(ids).size).toBe(2)
  })

  it('draws the divider on the first column of the group and the first column after it, in every row', () => {
    const { container } = render(<DataTable columns={pcols} rows={prows} rowKey={r => r.id} />)
    const edges = (sel: string) => Array.from(container.querySelectorAll(sel)).map(c => c.classList.contains('ds-table__groupedge'))
    expect(edges('thead tr.ds-table__groups > *')).toEqual([false, true, true])
    expect(edges('thead tr:last-child th')).toEqual([false, false, false, true, false, true])
    expect(edges('tbody tr td')).toEqual([false, false, false, true, false, true])
    expect(edges('tfoot td')).toEqual([false, false, false, true, false, true])
    // the other cell classes are kept
    expect(container.querySelectorAll('tbody td')[3].className).toBe('ds-num ds-table__groupedge')
  })

  it('the whole thead is the sticky block (class present, css rule sticks it)', () => {
    const { container } = render(<DataTable columns={pcols} rows={prows} rowKey={r => r.id} maxHeight={200} />)
    expect(container.querySelector('thead')!.className).toBe('ds-table__head--sticky')
    expect(container.querySelector('table')!.classList.contains('ds-table--grouped')).toBe(true)
    const css = readFileSync(resolve(__dirname, '../components.css'), 'utf8')
    const rule = (selector: string) => { const i = css.indexOf(selector + ' {'); expect(i, selector).toBeGreaterThanOrEqual(0); return css.slice(i, css.indexOf('}', i)) }
    expect(rule('.ds-table--grouped .ds-table__head--sticky')).toContain('position: sticky')
    expect(rule('.ds-table-wrap--x .ds-table--grouped .ds-table__head--sticky')).toContain('top: 0')
    expect(rule('.ds-table .ds-table__groupedge')).toMatch(/border-left: 2px solid var\(--[a-z-]+\)/)
  })

  it('separate runs of the same group name get separate headers; the expand column gets an empty cell', () => {
    const split: Column<P>[] = [
      { key: 'interest', header: 'Interest', group: 'Income' },
      { key: 'period', header: 'Period' },
      { key: 'penalties', header: 'Penalties', group: 'Income' },
    ]
    const { container } = render(<DataTable columns={split} rows={prows} rowKey={r => r.id} renderExpanded={() => <p>detail</p>} />)
    const top = Array.from(container.querySelectorAll('thead tr.ds-table__groups > *'))
    expect(top.map(c => `${c.tagName}:${(c as HTMLTableCellElement).colSpan}`)).toEqual(['TD:1', 'TH:1', 'TD:1', 'TH:1'])
    expect(top[0].className).toBe('ds-table__expcell')
    expect(top[1].id).not.toBe(top[3].id)
    // a group that starts the table has no divider on its left
    expect(top[1].classList.contains('ds-table__groupedge')).toBe(false)
  })

  it('sorting still works on a grouped column', async () => {
    const two = [...prows, { ...prows[0], id: 'b', period: '2026-07', interest: 2 }]
    const sortable = pcols.map(c => c.key === 'interest' ? { ...c, sortValue: (r: P) => r.interest } : c)
    render(<DataTable columns={sortable} rows={two} rowKey={r => r.id} />)
    await userEvent.click(screen.getByRole('button', { name: /Interest/ }))
    expect(bodyRows()[0].textContent).toContain('2026-07')
  })

  it('without any group the markup is exactly as before', () => {
    const plain = pcols.map(c => { const { group, ...rest } = c; void group; return rest })
    const { container } = render(<DataTable columns={plain} rows={prows} rowKey={r => r.id} caption="Balance history" />)
    expect(container.querySelectorAll('thead tr')).toHaveLength(1)
    expect(container.querySelector('table')!.className).toBe('ds-table')
    expect(container.querySelector('.ds-table__groupedge, .ds-table__groups, [headers], th[id]')).toBeNull()
    expect(container.querySelector('thead')!.outerHTML).toBe(
      '<thead><tr><th scope="col">Period</th><th scope="col" class="ds-num">Opening</th><th scope="col" class="ds-num">Closing</th>' +
      '<th scope="col" class="ds-num">Interest</th><th scope="col" class="ds-num">Penalties</th><th scope="col" class="ds-num">Contracts</th></tr></thead>')
    expect(container.querySelector('tbody')!.outerHTML).toBe(
      '<tbody><tr class="ds-row"><td class="ds-key">2026-08</td><td class="ds-num">100</td><td class="ds-num">90</td>' +
      '<td class="ds-num">5</td><td class="ds-num">1</td><td class="ds-num">7</td></tr></tbody>')
  })
})
