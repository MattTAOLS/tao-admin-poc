// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, within, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderPage, fakeApi, httpError, DEALS, PROGRAMS, PARTNERS, COVENANTS } from './helpers'

vi.mock('@/shell/api', async orig => ({ api: vi.fn(), isApiError: (await orig<typeof import('@/shell/api')>()).isApiError }))
import { api } from '@/shell/api'
import ProgramRecordPage from '../ProgramRecordPage'
import { CATALOGUE, changedLabels, groupRows, isChanged, labelError, labelRows, longLabelHint, matchesFilter, rowErrors, type DealLabels } from '../labels'

const mockApi = vi.mocked(api)
const routes: [string, JSX.Element][] = [['/admin/partners/:partnerId/programs/:programId', <ProgramRecordPage />]]
const FPIL = '/admin/partners/investor/programs/f-pil-2-0'
const MONEDA = DEALS[0]
const LABELS_PATH = `/master/deals/${MONEDA.slug}/labels`
const LAYOUT = 'fpil-2.0-settrep-v1'
/** What the API answers: every key with the layout or default name from contracts/labels.json, plus the deal's own. */
function dealLabels(own: Record<string, string> = {}, layout: string | null = LAYOUT): DealLabels {
  const effective = Object.fromEntries(CATALOGUE.keys.map(k => [k.key, own[k.key] ?? (layout ? k.layouts?.[layout] : undefined) ?? k.default]))
  return { deal_slug: MONEDA.slug, layout, labels: own, effective, updated_at: null, updated_by: null }
}
// One deliberate change: Moneda already has one label of its own.
const OWN = { 'contracts.closing': 'Closing contracts' }
const master = { 'GET /master/partners': PARTNERS, 'GET /master/programs': PROGRAMS, 'GET /master/deals': DEALS.filter(d => d.program_slug === 'f-pil-2-0'), 'GET /master/covenants': COVENANTS }
const REASON = 'The SLFA calls these lines by other names.'

async function openLabels(role = 'tao_admin') {
  renderPage(FPIL, routes, role)
  await userEvent.click(await screen.findByRole('button', { name: 'Labels of Moneda Capital Corp.' }))
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByRole('button', { name: /^Balances/ })
  return dialog
}
const openGroup = (dialog: HTMLElement, name: RegExp) => userEvent.click(within(dialog).getByRole('button', { name }))
/** Typing by change event: the dialog holds up to 103 rows, and key-by-key typing is slow on a loaded machine. */
const type = (el: HTMLElement, text: string) => { fireEvent.change(el, { target: { value: (el as HTMLInputElement).value + text } }) }
const clear = (el: HTMLElement) => { fireEvent.change(el, { target: { value: '' } }) }
const box = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name }) as HTMLInputElement

beforeEach(() => { mockApi.mockReset() })

describe('label helpers', () => {
  it('reads the catalogue from contracts/labels.json: 103 keys in 8 groups', () => {
    const rows = labelRows(dealLabels())
    expect(rows).toHaveLength(103)
    expect(groupRows(rows).map(g => `${g.group} ${g.rows.length}`).sort()).toEqual(['Aging 9', 'Balances 28', 'Contracts 5', 'Covenants 7',
      'Cumulative net losses 24', 'Financial ratios 4', 'Ratio history 10', 'Roll-forward by month 16'])
    expect(groupRows(rows)[0].group).toBe('Balances')
    expect(CATALOGUE.max_length).toBe(60)
  })
  it('the standard name is the layout name when the catalogue has one, else the default', () => {
    const by = (d: DealLabels) => Object.fromEntries(labelRows(d).map(r => [r.key, r]))
    expect(by(dealLabels())['rollforward.charge_off']).toMatchObject({ standard: 'NPV adjustment', source: 'layout' })
    expect(by(dealLabels({}, null))['rollforward.charge_off']).toMatchObject({ standard: 'Charge-off', source: 'default' })
    expect(by(dealLabels(OWN))['contracts.closing']).toMatchObject({ standard: 'Closing', source: 'default', own: 'Closing contracts' })
  })
  it('filters on the standard name, the saved name and the typed name', () => {
    const r = labelRows(dealLabels(OWN)).find(x => x.key === 'contracts.closing')!
    expect(matchesFilter(r, 'closing')).toBe(true)
    expect(matchesFilter(r, ' CONTRACTS ')).toBe(true)
    expect(matchesFilter(r, 'units')).toBe(false)
    expect(matchesFilter(r, 'units', 'Closing units')).toBe(true)
  })
  it('validates a name and sends only what changed', () => {
    expect(labelError('')).toBeUndefined()
    expect(labelError('   ')).toMatch(/only spaces/)
    expect(labelError('x'.repeat(60))).toBeUndefined()
    expect(labelError('x'.repeat(61))).toBe('Too long: 61 characters, the limit is 60.')
    const rows = labelRows(dealLabels(OWN))
    const closing = rows.find(r => r.key === 'contracts.closing')!
    expect(isChanged(closing, { 'contracts.closing': 'Closing contracts ' })).toBe(false)
    expect(changedLabels(rows, { 'contracts.closing': '', 'contracts.opening': ' Opening contracts ', 'contracts.change_abs': '' }))
      .toEqual({ 'contracts.closing': null, 'contracts.opening': 'Opening contracts' })
  })
})

describe('Labels of a deal', () => {
  it('opens from the Deals table: help line, groups from the catalogue, standard names with their source', async () => {
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(OWN) }))
    const dialog = await openLabels()
    expect(within(dialog).getByRole('heading', { name: 'Labels · Moneda Capital Corp.' })).toBeTruthy()
    expect(within(dialog).getByText('Names change on the review screen and in the partner portals for this deal. Values and checks are not affected.')).toBeTruthy()
    expect(within(dialog).getByText(/Report layout/).textContent).toContain('fpil-2.0-settrep-v1. 1 name of this deal’s own.')
    const groups = within(dialog).getAllByRole('button', { expanded: false }).concat(within(dialog).getAllByRole('button', { expanded: true }))
    expect(groups).toHaveLength(8)
    // The first group is open, the others closed.
    expect(within(dialog).getByRole('button', { name: /^Balances 28 names/ }).getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).getByRole('table', { name: 'Balances names' })).toBeTruthy()
    expect(within(dialog).queryByRole('table', { name: 'Contracts names' })).toBeNull()
    await openGroup(dialog, /^Contracts 5 names · 1 of this deal’s own/)
    const contracts = within(dialog).getByRole('table', { name: 'Contracts names' })
    expect(within(contracts).getAllByRole('row')).toHaveLength(6)
    const closing = box(dialog, 'Name for Closing (Contracts)')
    expect(closing.value).toBe('Closing contracts'); expect(closing.placeholder).toBe('Closing')
    expect(within(closing.closest('tr')!).getByText('Default name')).toBeTruthy()
    expect(within(closing.closest('tr')!).getByText('Own name')).toBeTruthy()
    const opening = box(dialog, 'Name for Opening (Contracts)')
    expect(opening.value).toBe(''); expect(opening.placeholder).toBe('Opening')
    await openGroup(dialog, /^Roll-forward by month/)
    expect(within(box(dialog, 'Name for NPV adjustment (Roll-forward by month)').closest('tr')!).getByText('Report layout name')).toBeTruthy()
  })

  it('the text filter narrows the groups and opens them; Open all and Close all', async () => {
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(OWN) }))
    const dialog = await openLabels()
    type(within(dialog).getByLabelText('Find a name'), 'npv adj')
    expect(within(dialog).getAllByRole('table').map(t => t.getAttribute('aria-label'))).toEqual(['Roll-forward by month names'])
    expect(within(dialog).getByRole('button', { name: /^Roll-forward by month 1 of 16 names/ })).toBeTruthy()
    expect(within(dialog).getAllByRole('textbox').map(i => i.getAttribute('aria-label')).filter(Boolean)).toEqual(['Name for NPV adjustment (Roll-forward by month)'])
    clear(within(dialog).getByLabelText('Find a name'))
    type(within(dialog).getByLabelText('Find a name'), 'zzzz')
    expect(within(dialog).getByText('No name matches “zzzz”.')).toBeTruthy()
    clear(within(dialog).getByLabelText('Find a name'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open all' }))
    expect(within(dialog).getAllByRole('table')).toHaveLength(8)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close all' }))
    expect(within(dialog).queryAllByRole('table')).toHaveLength(0)
  })

  it('marks changed rows, resets a row to the standard name, and sends only the changed keys in one PUT', async () => {
    const puts: unknown[] = []
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(OWN),
      [`PUT ${LABELS_PATH}`]: (_p: string, init?: RequestInit) => {
        puts.push(JSON.parse(init!.body as string))
        return { ...dealLabels({ 'contracts.opening': 'Opening contracts' }), updated_at: '2026-11-30T15:00:00Z', updated_by: 'tao_admin' }
      } }))
    const dialog = await openLabels()
    await openGroup(dialog, /^Contracts/)
    const opening = box(dialog, 'Name for Opening (Contracts)')
    type(opening, 'Opening contracts')
    expect(within(opening.closest('tr')!).getByText('Changed')).toBeTruthy()
    // Typed and then reset: the row is not changed any more.
    const change = box(dialog, 'Name for Change (Contracts)')
    type(change, 'Net change')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Change (Contracts)' }))
    expect(change.value).toBe(''); expect(within(change.closest('tr')!).getByText('Standard')).toBeTruthy()
    // Reset on a saved name sends null.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Closing (Contracts)' }))
    expect(box(dialog, 'Name for Closing (Contracts)').value).toBe('')
    expect(within(box(dialog, 'Name for Closing (Contracts)').closest('tr')!).getByText('Reset to standard')).toBeTruthy()
    expect(within(dialog).getByText('2 changed')).toBeTruthy()
    type(within(dialog).getByLabelText(/Reason/), REASON)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save 2 names' }))
    await waitFor(() => expect(puts).toEqual([{ labels: { 'contracts.opening': 'Opening contracts', 'contracts.closing': null }, reason: REASON }]))
    // Toast and the new state: the dialog stays open on what the API returned.
    expect(await screen.findByText('Labels saved for Moneda Capital Corp.')).toBeTruthy()
    expect(within(dialog).getByRole('status').textContent).toBe('Saved. 2 names changed.')
    expect(box(dialog, 'Name for Opening (Contracts)').value).toBe('Opening contracts')
    expect(within(box(dialog, 'Name for Opening (Contracts)').closest('tr')!).getByText('Own name')).toBeTruthy()
    expect(box(dialog, 'Name for Closing (Contracts)').value).toBe('')
    expect(within(dialog).queryByText(/changed$/)).toBeNull()
    expect(within(dialog).getByText(/last changed/)).toBeTruthy()
    expect((within(dialog).getByLabelText(/Reason/) as HTMLTextAreaElement).value).toBe('')
  })

  it('does not send when nothing changed, a name is only spaces or too long, or the reason is short', async () => {
    const put = vi.fn(() => dealLabels())
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(), [`PUT ${LABELS_PATH}`]: put }))
    const dialog = await openLabels()
    const save = () => userEvent.click(within(dialog).getByRole('button', { name: /^Save/ }))
    await save()
    expect(within(dialog).getByText('No name is changed yet.')).toBeTruthy()
    const opening = box(dialog, 'Name for Opening (Balances)')
    fireEvent.change(opening, { target: { value: '   ' } })
    expect(within(opening.closest('tr')!).getByRole('alert').textContent).toBe('A name can’t be only spaces. Type a name, or use Reset.')
    type(within(dialog).getByLabelText(/Reason/), REASON)
    await save()
    expect(within(dialog).getByText('1 name can’t be saved. Fix the marked row.')).toBeTruthy()
    fireEvent.change(opening, { target: { value: 'x'.repeat(61) } })
    expect(within(opening.closest('tr')!).getByRole('alert').textContent).toBe('Too long: 61 characters, the limit is 60.')
    await save()
    expect(put).not.toHaveBeenCalled()
    // A valid name but a short reason.
    fireEvent.change(opening, { target: { value: 'Opening NPV' } })
    clear(within(dialog).getByLabelText(/Reason/)); type(within(dialog).getByLabelText(/Reason/), 'too short')
    await save()
    expect(within(dialog).getByText('Required, at least 10 characters.')).toBeTruthy()
    expect(put).not.toHaveBeenCalled()
    type(within(dialog).getByLabelText(/Reason/), ', now longer')
    await save()
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  })

  it('shows the API’s 422 message at the foot of the form and on the row it names; nothing is marked saved', async () => {
    const message = 'balances.opening: label is longer than 60 characters'
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(), [`PUT ${LABELS_PATH}`]: httpError(422, 'invalid', message) }))
    const dialog = await openLabels()
    const opening = box(dialog, 'Name for Opening (Balances)')
    type(opening, 'Opening NPV')
    type(box(dialog, 'Name for Principal (Balances)'), 'Principal collections')
    type(within(dialog).getByLabelText(/Reason/), REASON)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save 2 names' }))
    await waitFor(() => expect(within(dialog).getAllByText(message)).toHaveLength(2))
    expect(within(opening.closest('tr')!).getByRole('alert').textContent).toBe(message)
    expect(within(box(dialog, 'Name for Principal (Balances)').closest('tr')!).queryByRole('alert')).toBeNull()
    // The typed names stay, still marked changed.
    expect(opening.value).toBe('Opening NPV')
    expect(within(dialog).getByText('2 changed')).toBeTruthy()
    expect(within(dialog).queryByRole('status')).toBeNull()
  })

  it('marks the one row a 422’s errors[] names by key, with that entry’s message, and opens its group', async () => {
    const message = 'the labels cannot be saved'
    const refused = Object.assign(httpError(422, 'invalid', message), { errors: [{ key: 'contracts.opening', message: 'longer than 60 characters' }] })
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(), [`PUT ${LABELS_PATH}`]: refused }))
    const dialog = await openLabels()
    type(box(dialog, 'Name for Opening (Balances)'), 'Opening NPV')
    await openGroup(dialog, /^Contracts/)
    type(box(dialog, 'Name for Opening (Contracts)'), 'Opening contracts')
    await openGroup(dialog, /^Contracts/)                      // closed again: the refusal opens it
    expect(within(dialog).queryByRole('table', { name: 'Contracts names' })).toBeNull()
    type(within(dialog).getByLabelText(/Reason/), REASON)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save 2 names' }))
    const row = (await within(dialog).findByRole('textbox', { name: 'Name for Opening (Contracts)' })).closest('tr')!
    expect(within(row).getByRole('alert').textContent).toBe('longer than 60 characters')
    expect(within(box(dialog, 'Name for Opening (Balances)').closest('tr')!).queryByRole('alert')).toBeNull()
    expect(within(dialog).getByText(message)).toBeTruthy()
    // Typing again clears the API's marks.
    type(box(dialog, 'Name for Opening (Contracts)'), ' 2')
    expect(within(row).queryByRole('alert')).toBeNull()
  })

  it('marks two failing rows in two groups, each with its own message, and opens both groups', async () => {
    const refused = Object.assign(httpError(422, 'invalid', 'the labels cannot be saved'), { errors: [
      { key: 'contracts.opening', message: 'longer than 60 characters' },
      { type: 'string_type', loc: ['body', 'labels', 'aging.days_31_60'], msg: 'Input should be a valid string' },
      { key: 'not.sent', message: 'not a key of contracts/labels.json' },
    ] })
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(), [`PUT ${LABELS_PATH}`]: refused }))
    const dialog = await openLabels()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open all' }))
    const aging = CATALOGUE.keys.find(k => k.key === 'aging.days_31_60')!
    const agingBox = `Name for ${aging.layouts?.[LAYOUT] ?? aging.default} (Aging)`
    type(box(dialog, 'Name for Opening (Contracts)'), 'Opening contracts')
    type(box(dialog, agingBox), 'Not past due')
    type(box(dialog, 'Name for Opening (Balances)'), 'Opening NPV')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close all' }))
    type(within(dialog).getByLabelText(/Reason/), REASON)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save 3 names' }))
    await waitFor(() => expect(within(dialog).getAllByRole('table').map(t => t.getAttribute('aria-label'))).toEqual(['Contracts names', 'Aging names']))
    expect(within(box(dialog, 'Name for Opening (Contracts)').closest('tr')!).getByRole('alert').textContent).toBe('longer than 60 characters')
    expect(within(box(dialog, agingBox).closest('tr')!).getByRole('alert').textContent).toBe('Input should be a valid string')
    expect(box(dialog, agingBox).getAttribute('aria-invalid')).toBe('true')
  })

  it('without errors[] the rows come from the message: one part per key', () => {
    const message = 'balances.opening: longer than 60 characters; contracts.opening: a label cannot be empty; send null to remove it'
    expect(rowErrors({ message }, ['balances.opening', 'contracts.opening', 'balances.principal'])).toEqual({
      'balances.opening': 'balances.opening: longer than 60 characters',
      'contracts.opening': 'contracts.opening: a label cannot be empty; send null to remove it',
    })
    // errors[] that names no sent key: the message decides.
    expect(rowErrors({ message, errors: [{ type: 'missing', loc: ['body', 'reason'], msg: 'Field required' }] }, ['balances.opening']))
      .toEqual({ 'balances.opening': 'balances.opening: longer than 60 characters' })
    expect(rowErrors({ message: 'boom' }, ['balances.opening'])).toEqual({})
  })

  it('past 40 characters a changed row shows its length and the wrap hint; 60 stays the limit', async () => {
    expect(longLabelHint('x'.repeat(40))).toBeUndefined()
    expect(longLabelHint(` ${'x'.repeat(41)} `)).toBe('41 of 60 characters. Long names wrap in table headers.')
    expect(longLabelHint('x'.repeat(61))).toBeUndefined()
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels({ 'balances.principal': 'x'.repeat(45) }) }))
    const dialog = await openLabels()
    const opening = box(dialog, 'Name for Opening (Balances)')
    const row = opening.closest('tr')!
    fireEvent.change(opening, { target: { value: 'x'.repeat(40) } })
    expect(within(row).queryByText(/Long names wrap/)).toBeNull()
    fireEvent.change(opening, { target: { value: 'x'.repeat(52) } })
    const hint = within(row).getByText('52 of 60 characters. Long names wrap in table headers.')
    expect(hint.getAttribute('role')).toBeNull()
    expect(opening.getAttribute('aria-describedby')).toBe(hint.id)
    expect(opening.getAttribute('aria-invalid')).toBeNull()
    fireEvent.change(opening, { target: { value: 'x'.repeat(61) } })
    expect(within(row).queryByText(/Long names wrap/)).toBeNull()
    expect(within(row).getByRole('alert').textContent).toBe('Too long: 61 characters, the limit is 60.')
    // A saved long name that is not changed shows no hint.
    expect(within(box(dialog, 'Name for Principal (Balances)').closest('tr')!).queryByText(/Long names wrap/)).toBeNull()
  })

  it('a failed load offers Try again', async () => {
    let fail = true
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: () => (fail ? httpError(500, 'x', 'boom') : dealLabels()) }))
    renderPage(FPIL, routes)
    await userEvent.click(await screen.findByRole('button', { name: 'Labels of Moneda Capital Corp.' }))
    const dialog = screen.getByRole('dialog')
    expect((await within(dialog).findByRole('alert')).textContent).toContain('The labels could not be loaded: boom')
    fail = false
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(await within(dialog).findByRole('button', { name: /^Balances/ })).toBeTruthy()
  })

  it('TAO Analyst reads only: boxes disabled, no Reset, no reason, no Save', async () => {
    const put = vi.fn()
    mockApi.mockImplementation(fakeApi({ ...master, [`GET ${LABELS_PATH}`]: dealLabels(OWN), [`PUT ${LABELS_PATH}`]: put }))
    const dialog = await openLabels('tao_analyst')
    expect(within(dialog).getByText('Read only. Only TAO Admin can change labels.')).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open all' }))
    const boxes = within(dialog).getAllByRole('textbox').filter(i => i.getAttribute('aria-label')?.startsWith('Name for'))
    expect(boxes).toHaveLength(103)
    expect(boxes.every(i => (i as HTMLInputElement).disabled)).toBe(true)
    expect(box(dialog, 'Name for Closing (Contracts)').value).toBe('Closing contracts')
    expect(within(dialog).queryByRole('button', { name: /^Reset/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /^Save/ })).toBeNull()
    expect(within(dialog).queryByLabelText(/Reason/)).toBeNull()
    expect(put).not.toHaveBeenCalled()
  })
})
