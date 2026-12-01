// @vitest-environment jsdom
/** Tester decision 1: the Extracted values panel takes its row and column names from the deal's labels
 * (contracts/labels.json, GET /master/deals/{deal_slug}/labels). The upload, extraction and audit entries are the
 * recorded Moneda ones; the labels response is built from the catalogue the way the contract describes `effective`
 * (deal's own label, else the layout's name, else the default), with two labels of the deal's own. */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, on, renderPage, setRole, clone, type Handler } from './helpers'
import ReviewPage from '../ReviewPage'
import ReportsLibraryPage from '../ReportsLibraryPage'
import { LABELS, LAYOUT_LABELS, PROSE_KEYS, builtInName, labelKey, labelsFor } from '../lib/labels'
import { pointerLabel } from '../lib/corrections'
import { numericCandidates, searchCandidates } from '../lib/edits'
import { effectiveOf } from '../lib/dealLabels'
import type { Extraction, Upload } from '../lib/types'
import uploadFx from './fixtures/upload-moneda.json'
import findingsFx from './fixtures/findings-moneda.json'
import extractionFx from './fixtures/extraction-moneda.json'
import auditFx from './fixtures/audit-moneda.json'
import deals from './fixtures/deals.json'
import programs from './fixtures/programs.json'

type Entry = { key: string; group: string; default: string; layouts?: Record<string, string> }
const CATALOGUE = JSON.parse(readFileSync(resolve(__dirname, '../../../..', 'contracts/labels.json'), 'utf8')) as { keys: Entry[] }
const ALL = LABELS as unknown as Record<string, Record<string, string>>

const ex = extractionFx as unknown as Extraction
const LAYOUT = 'fpil-2.0-settrep-v1'
// The deal's own labels: a Balances row, and the Roll-forward column this layout hides (sourced zeros in every month).
const OWN = { 'balances.closing': 'Closing NPV', 'rollforward.charge_off': 'NPV write-down' }
const EFFECTIVE: Record<string, string> = Object.fromEntries(CATALOGUE.keys.map(k => [k.key, OWN[k.key as keyof typeof OWN] ?? k.layouts?.[LAYOUT] ?? k.default]))
const DEAL_LABELS = { deal_slug: uploadFx.deal_slug, layout: LAYOUT, labels: OWN, effective: EFFECTIVE, updated_at: null, updated_by: null }
const LABELS_PATH = new RegExp(`^/master/deals/${uploadFx.deal_slug}/labels$`)

describe('contracts/labels.json and lib/labels.ts agree', () => {
  it('every catalogue key is in LABELS with the same default', () => {
    expect(CATALOGUE.keys.length).toBeGreaterThan(0)
    for (const k of CATALOGUE.keys) {
      const [s, name, ...more] = k.key.split('.')
      expect(more, k.key).toEqual([])
      expect(ALL[s]?.[name], k.key).toBe(k.default)
    }
  })

  it('every LABELS entry except the four prose ones is in the catalogue', () => {
    const inCatalogue = new Set(CATALOGUE.keys.map(k => k.key))
    const mine = Object.entries(ALL).flatMap(([s, names]) => Object.keys(names).map(n => `${s}.${n}`))
    expect([...PROSE_KEYS].sort()).toEqual(['balances.of_which', 'rollforward.income_group', 'rollforward.interest_earlier', 'rollforward.interest_earlier_note'])
    expect(mine.filter(k => !PROSE_KEYS.has(k)).sort()).toEqual([...inCatalogue].sort())
    for (const k of PROSE_KEYS) expect(inCatalogue.has(k), k).toBe(false)
  })

  it('LAYOUT_LABELS is the catalogue\'s layouts', () => {
    const fromCatalogue: Record<string, Record<string, string>> = {}
    for (const k of CATALOGUE.keys) for (const [layout, name] of Object.entries(k.layouts ?? {})) (fromCatalogue[layout] ??= {})[k.key] = name
    const mine: Record<string, Record<string, string>> = {}
    for (const [layout, over] of Object.entries(LAYOUT_LABELS)) {
      for (const [s, names] of Object.entries(over)) for (const [n, name] of Object.entries(names as Record<string, string>)) (mine[layout] ??= {})[`${s}.${n}`] = name
    }
    expect(mine).toEqual(fromCatalogue)
  })
})

describe('labelsFor: the deal\'s names over the built-in ones', () => {
  it('effective replaces the layout name and the default; a key it does not return keeps the built-in name', () => {
    const builtIn = labelsFor(ex)
    expect(builtIn.rollforward.charge_off).toBe('NPV adjustment')          // the layout's name
    const L = labelsFor(ex, { 'rollforward.charge_off': 'NPV write-down', 'balances.closing': 'Closing NPV' })
    expect(L.rollforward.charge_off).toBe('NPV write-down')
    expect(L.balances.closing).toBe('Closing NPV')
    expect(L.balances.opening).toBe(LABELS.balances.opening)
    expect(L.contracts).toBe(builtIn.contracts)
    expect(LABELS.balances.closing).toBe('Closing')                        // the built-in maps are not written to
    expect(labelsFor(ex).rollforward.charge_off).toBe('NPV adjustment')
  })

  it('without effective, or with one that changes nothing, the result is the built-in object', () => {
    expect(labelsFor(undefined, undefined)).toBe(LABELS)
    expect(labelsFor(undefined, {})).toBe(LABELS)
    expect(labelsFor(undefined, Object.fromEntries(CATALOGUE.keys.map(k => [k.key, k.default])))).toBe(LABELS)
  })

  it('an empty name and a prose key are ignored', () => {
    const L = labelsFor(undefined, { 'balances.closing': '  ', 'rollforward.income_group': 'Other', 'balances.of_which': 'x' })
    expect(L).toBe(LABELS)
  })

  it('a response that is not a DealLabels object gives no names', () => {
    expect(effectiveOf(deals)).toBeUndefined()
    expect(effectiveOf(null)).toBeUndefined()
    expect(effectiveOf({ effective: [] })).toBeUndefined()
    expect(effectiveOf({ effective: { 'balances.closing': 'Closing NPV', 'balances.opening': 7 } })).toEqual({ 'balances.closing': 'Closing NPV' })
  })
})

describe('text built from a pointer', () => {
  it('names the value by its catalogue key', () => {
    expect(labelKey('/period_history/3/charge_off')).toBe('rollforward.charge_off')
    expect(labelKey('/tranche_balance/closing')).toBe('balances.closing')
    expect(labelKey('/tranche_amount/closing')).toBe('balances.closing')
    expect(labelKey('/program/program_utilization_pct')).toBe('balances.program_utilization_pct')
    expect(labelKey('/prior_closing_contracts')).toBe('contracts.prior_closing_contracts')
    expect(labelKey('/prior_closing_tranche_balance')).toBe('balances.prior_closing_balance')
    expect(labelKey('/covenants/0/threshold')).toBe('covenants.threshold')
    expect(labelKey('/financial_ratios/2/value')).toBe('ratios.value')
    expect(labelKey('/period_history/3')).toBeNull()
    expect(labelKey('/period_history/3/closing_amount')).toBeNull()         // a value the panel does not name
    expect(labelKey('/settlement_date')).toBeNull()
    expect(builtInName(ex, '/period_history/3/charge_off')).toBe('NPV adjustment')
  })

  it('uses the deal\'s names when given them, and is unchanged without', () => {
    expect(pointerLabel(ex.deal, '/tranche_balance/closing')).toBe('Tranche balance · closing')
    expect(pointerLabel(ex.deal, '/tranche_balance/closing', EFFECTIVE)).toBe('Tranche balance · Closing NPV')
    expect(pointerLabel(ex.deal, '/period_history/3/charge_off', EFFECTIVE)).toBe('Roll-forward Aug 2026 · NPV write-down')
    expect(pointerLabel(ex.deal, '/program/program_amount', { 'balances.facility': 'Programme' })).toBe('Programme · program amount')
    expect(pointerLabel(ex.deal, '/prior_closing_contracts', EFFECTIVE)).toBe('Prior closing contracts')
    // No name in the catalogue for this one: the words stay.
    expect(pointerLabel(ex.deal, '/period_history/3/closing_amount', EFFECTIVE)).toBe('Roll-forward Aug 2026 · closing amount')
  })

  it('the Correct search finds a value by the deal\'s name and by the built-in ones', () => {
    const all = numericCandidates(ex, EFFECTIVE)
    const found = (q: string) => searchCandidates(all, q, Infinity).map(c => c.pointer)
    expect(all.find(c => c.pointer === '/tranche_balance/closing')!.label).toBe('Tranche balance · Closing NPV')
    expect(found('closing npv')).toContain('/tranche_balance/closing')        // the deal's name
    expect(found('tranche balance · closing')).toContain('/tranche_balance/closing')   // the text shown before
    expect(found('npv write-down')).toContain('/period_history/3/charge_off')
    expect(found('npv adjustment')).toContain('/period_history/3/charge_off')  // the layout's built-in name
    expect(found('charge off')).toContain('/period_history/3/charge_off')
    // Without deal names the candidates are as before, and still found by the panel's name.
    const plain = numericCandidates(ex)
    expect(plain.find(c => c.pointer === '/tranche_balance/closing')!.label).toBe('Tranche balance · closing')
    expect(searchCandidates(plain, 'npv adjustment', Infinity).map(c => c.pointer)).toContain('/period_history/3/charge_off')
  })
})

const ID = uploadFx.id
const base: Handler[] = [
  on('GET', new RegExp(`^/uploads/${ID}$`), () => ({ body: clone(uploadFx) })),
  on('GET', new RegExp(`^/uploads/${ID}/findings$`), () => ({ body: clone(findingsFx) })),
  on('GET', new RegExp(`^/uploads/${ID}/extraction`), () => ({ body: extractionFx })),
  on('GET', /^\/audit\?upload_id=/, () => ({ body: clone(auditFx) })),
  on('GET', /^\/master\/deals$/, () => ({ body: deals })),
  on('GET', /^\/master\/programs/, () => ({ body: programs })),
]
const showReview = () => renderPage(<ReviewPage />, { path: `/admin/uploads/queue/${ID}`, route: '/admin/uploads/queue/:uploadId' })
const balances = () => document.getElementById('rv-sec-balances')!.closest('section') as HTMLElement
const kvLabels = () => [...balances().querySelectorAll('.rv-kv__label')].map(e => e.textContent)

/** Holds the labels response until the returned function is called; every other request is answered at once. */
function gateLabels(handlers: Handler[]) {
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  mockApi(handlers)
  const plain = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace(/^.*\/api\/v1/, '')
    if (!LABELS_PATH.test(path)) return plain(input, init)
    await gate
    return new Response(JSON.stringify(DEAL_LABELS), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return release
}
/** The built-in names the deal's labels (OWN) replace, as the page and the dialog would print them. */
const BUILT_IN = ['NPV adjustment', 'Edit Tranche balance, Closing', 'Correct Tranche balance, Closing', 'Tranche balance · closing']
/** Records every one of `texts` that is ever in the document (as an element's own text, at the end of a line that
 * lists names, or as an aria-label), from now until stop(). */
function watchFor(texts: string[]) {
  const hit = new Set<string>()
  const scan = () => {
    const labels = [...document.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label') ?? '')
    const leaves = [...document.querySelectorAll('body *')].filter(e => e.children.length === 0).map(e => e.textContent ?? '')
    for (const t of texts) if (labels.includes(t) || leaves.some(x => x === t || x.endsWith(': ' + t))) hit.add(t)
  }
  const mo = new MutationObserver(scan)
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true })
  scan()
  return { stop: () => { scan(); mo.disconnect(); return [...hit] } }
}

describe('Review page: Extracted values with the deal\'s labels', () => {
  it('rows, aria-labels and the Not shown line use the deal\'s names', async () => {
    setRole('tao_admin')
    const calls = mockApi([on('GET', LABELS_PATH, () => ({ body: DEAL_LABELS })), ...base])
    showReview()
    await waitFor(() => expect(screen.getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV write-down'), { timeout: 20000 })
    expect(calls.filter(c => LABELS_PATH.test(c.path))).toHaveLength(1)
    expect(kvLabels()).toContain('Closing NPV')
    expect(within(balances()).getByRole('button', { name: 'Edit Tranche balance, Closing NPV' })).toBeTruthy()
    expect(within(balances()).queryByRole('button', { name: 'Edit Tranche balance, Closing' })).toBeNull()
    expect(within(balances()).getByRole('button', { name: /^Comment on Tranche balance, Closing NPV/ })).toBeTruthy()
    expect(within(balances()).getByRole('button', { name: /^p\. \d+: Tranche balance, Closing NPV, open source page$/ })).toBeTruthy()
    // A name the deal did not change is the catalogue's.
    expect(kvLabels()).toContain('Opening')
    // Covenant controls take the catalogue's column names.
    expect(screen.getAllByRole('button', { name: /^Edit Covenant .+, Threshold$/ }).length).toBeGreaterThan(0)
  }, 60000)

  it('while the labels load the card waits and the rest of the page does not; then the deal\'s names', async () => {
    // Wave G: the built-in name is never rendered when the labels response overrides it.
    setRole('tao_admin')
    const release = gateLabels(base)
    const seen = watchFor(BUILT_IN)
    showReview()
    // The header, the findings and the decision footer are there while the labels request is still open.
    await screen.findByRole('region', { name: 'Decision' })
    await screen.findByRole('region', { name: 'block findings' })
    await screen.findByRole('region', { name: 'Activity' })
    // The extraction has arrived (the Report card shows its pass), and the Extracted values card is still its skeleton.
    await screen.findByText(/^Pass \d/)
    expect(screen.getByTestId('values-loading')).toBeTruthy()
    expect(document.getElementById('rv-sec-balances')).toBeNull()
    expect(screen.queryByTestId('hidden-columns')).toBeNull()
    release()
    await waitFor(() => expect(screen.getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV write-down'), { timeout: 20000 })
    expect(within(balances()).getByRole('button', { name: 'Edit Tranche balance, Closing NPV' })).toBeTruthy()
    expect(screen.queryByTestId('values-loading')).toBeNull()
    expect(seen.stop()).toEqual([])
  }, 60000)

  it.each([
    ['a 500', { status: 500, body: { code: 'server_error', message: 'boom' } }],
    ['a 404 (the API before this route)', { status: 404, body: { code: 'not_found', message: 'Not Found' } }],
  ])('%s from the labels request leaves the built-in names and shows no error', async (_name, response) => {
    setRole('tao_admin')
    const calls = mockApi([on('GET', LABELS_PATH, () => response), ...base])
    showReview()
    expect((await screen.findByTestId('hidden-columns')).textContent).toBe('Not shown, no values in any month: NPV adjustment')
    await waitFor(() => expect(calls.some(c => LABELS_PATH.test(c.path))).toBe(true))
    await screen.findByRole('region', { name: 'Activity' })
    expect(within(balances()).getByRole('button', { name: 'Edit Tranche balance, Closing' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Edit Covenant .+, threshold$/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.querySelector('.ds-state')).toBeNull()
    expect(screen.getByRole('region', { name: 'Decision' })).toBeTruthy()
  }, 60000)
})

describe('Reports library: Correct a value with the deal\'s labels', () => {
  const pub = { ...(uploadFx as unknown as Upload), status: 'published', published_at: '2026-11-05T16:02:00+00:00', published_version: 1 } as Upload
  const open = async (labels: Handler[]) => {
    const calls = mockApi([
      ...labels,
      on('GET', /^\/uploads\?status=published/, () => ({ body: [pub] })),
      on('GET', /^\/uploads\/[^/]+\/extraction/, () => ({ body: extractionFx })),
      on('GET', /^\/uploads\/[^/]+\/(findings|edits|corrections)$/, () => ({ body: [] })),
      on('GET', /^\/master\/deals$/, () => ({ body: deals })),
      on('GET', /^\/master\/programs/, () => ({ body: programs })),
    ])
    renderPage(<ReportsLibraryPage />)
    await userEvent.click(await screen.findByRole('button', { name: /^Correct a value of Moneda Capital Corp\./ }))
    const dlg = await screen.findByRole('dialog', { name: 'Correct a published value' })
    const panel = await within(dlg).findByTestId('pick-panel')
    return { calls, dlg, panel }
  }

  it('fetches the labels of the upload\'s deal; the panel, the picked row and the search use them', async () => {
    setRole('tao_admin')
    const { calls, dlg, panel } = await open([on('GET', LABELS_PATH, () => ({ body: DEAL_LABELS }))])
    await within(panel).findByRole('button', { name: 'Correct Tranche balance, Closing NPV' })
    expect(calls.filter(c => LABELS_PATH.test(c.path))).toHaveLength(1)
    expect(within(panel).getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV write-down')

    const search = within(dlg).getByRole('searchbox', { name: /Value/ })
    const hits = () => within(within(dlg).getByRole('list', { name: 'Matching values' })).getAllByRole('button').map(b => b.textContent ?? '')
    // By the deal's name.
    await userEvent.click(search); await userEvent.paste('closing npv')
    expect(hits().some(t => t.startsWith('Tranche balance · Closing NPV'))).toBe(true)
    expect(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing NPV' })).toBeTruthy()
    // By the built-in name: the same value, shown under the deal's name.
    await userEvent.clear(search); await userEvent.click(search); await userEvent.paste('tranche balance · closing')
    expect(hits().some(t => t.startsWith('Tranche balance · Closing NPV'))).toBe(true)
    expect(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing NPV' })).toBeTruthy()

    await userEvent.click(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing NPV' }))
    expect(within(dlg).getByRole('textbox', { name: 'New value for Tranche balance · Closing NPV' })).toBeTruthy()
  }, 120000)

  it('the value list waits for the labels: the built-in name is never rendered when the response overrides it', async () => {
    setRole('tao_admin')
    const release = gateLabels([
      on('GET', /^\/uploads\?status=published/, () => ({ body: [pub] })),
      on('GET', /^\/uploads\/[^/]+\/extraction/, () => ({ body: extractionFx })),
      on('GET', /^\/uploads\/[^/]+\/(findings|edits|corrections)$/, () => ({ body: [] })),
      on('GET', /^\/master\/deals$/, () => ({ body: deals })),
      on('GET', /^\/master\/programs/, () => ({ body: programs })),
    ])
    const seen = watchFor(BUILT_IN)
    renderPage(<ReportsLibraryPage />)
    await userEvent.click(await screen.findByRole('button', { name: /^Correct a value of Moneda Capital Corp\./ }))
    const dlg = await screen.findByRole('dialog', { name: 'Correct a published value' })
    // The dialog is open with its Reason field; the value list is a skeleton until the labels answer.
    expect(within(dlg).getByRole('textbox', { name: /Reason/ })).toBeTruthy()
    await new Promise(r => setTimeout(r, 300))
    expect(within(dlg).getByTestId('values-loading')).toBeTruthy()
    expect(within(dlg).queryByTestId('pick-panel')).toBeNull()
    expect(within(dlg).queryByRole('searchbox')).toBeNull()
    release()
    const panel = await within(dlg).findByTestId('pick-panel')
    expect(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing NPV' })).toBeTruthy()
    expect(within(panel).getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV write-down')
    expect(seen.stop()).toEqual([])
  }, 120000)

  it('a failed labels request leaves the dialog as it was', async () => {
    setRole('tao_admin')
    const { dlg, panel } = await open([on('GET', LABELS_PATH, () => ({ status: 500, body: { code: 'server_error', message: 'boom' } }))])
    expect(within(panel).getByRole('button', { name: 'Correct Tranche balance, Closing' })).toBeTruthy()
    expect(within(panel).getByTestId('hidden-columns').textContent).toBe('Not shown, no values in any month: NPV adjustment')
    expect(within(dlg).queryByRole('alert')).toBeNull()
  }, 120000)
})
