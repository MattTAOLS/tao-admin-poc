// @vitest-environment jsdom
/// <reference types="node" />
/** Wave F (tester feedback, docs/feedback/tao-admin-poc-tester-feedback_Brief_v2.md): source links a reviewer can
 * trust (W1), a bigger page view (W3), and the Note to partners offered from the templates (W4, check V-08).
 * Fixtures: fixtures/wave-f.ts, the recorded Moneda extraction with the wave F source fields added; the same
 * recording without them is the "older extraction" in every case. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mockApi, on, renderPage, setRole, clone, type Call } from './helpers'
import ReviewPage, { LINKS_RULE, NOT_OUTLINED } from '../ReviewPage'
import { ExtractedValues, SourceRef } from '../components/ExtractedValues'
import { EditProvider } from '../components/EditValue'
import { CommentsProvider } from '../components/Comments'
import { CROP_HEIGHT, PageViewer, VIEWER_SIZE } from '../components/PageImage'
import { findingBoxes, focusBox, linkStatus, provenance, rowBox } from '../lib/provenance'
import { pointerLabel } from '../lib/corrections'
import { covenantSummaryText, fillTemplate, noteTemplates, openFields, templatesFor } from '../lib/noteTemplates'
import type { Extraction, Finding, Setting, Upload } from '../lib/types'
import uploadFx from './fixtures/upload-moneda.json'
import findingsFx from './fixtures/findings-moneda.json'
import overrideFx from './fixtures/override-moneda.json'
import deals from './fixtures/deals.json'
import programs from './fixtures/programs.json'
import { DERIVED_FROM, FAILED, FAILED_NOTE, NEIGHBOUR, R23_ID, TEMPLATE_LEAF, UNVERIFIABLE, UNVERIFIABLE_NOTE, oldExtraction, r23Finding, waveFExtraction } from './fixtures/wave-f'

const css = readFileSync(resolve(process.cwd(), 'src/review/review.css'), 'utf8')
const OLD = oldExtraction()
const NEW = waveFExtraction()
const AUG_ROW = '/period_history/3'
const pages = (ex: Extraction, ptr: string) => { const p = provenance(ex, ptr); return p.kind === 'pages' ? p.pages.map(x => x.page) : p.kind }

describe('source links: provenance (W1)', () => {
  it('a row lists only the pages of cells that were read; a computed or template cell adds none', () => {
    // The August roll-forward row: read cells on pages 2 and 4; its period label (derived) and currency split (template) sat on page 1.
    expect(pages(NEW, AUG_ROW)).toEqual([2, 4])
    expect(pages(NEW, '/aging_history/0')).toEqual([11])
    expect(pages(NEW, '/financial_ratios/0')).toEqual([12])
  })
  it('an older extraction: a row lists the pages of its outlined cells, and keeps its pages when none is outlined', () => {
    expect(pages(OLD, AUG_ROW)).toEqual([2, 4])
    expect(pages(OLD, '/aging_history/0')).toEqual([11])
    // Covenant 5 has no outlined cell in the recording: the row keeps the page it had.
    expect(pages(OLD, '/covenants/4')).toEqual([14])
    // A single value is unchanged: its own page, whatever it is.
    expect(pages(OLD, '/contracts/change_abs')).toEqual([2])
    expect(pages(OLD, TEMPLATE_LEAF)).toEqual([1])
    expect(linkStatus(OLD, FAILED)).toBeNull()
    expect(linkStatus(OLD, AUG_ROW)).toBeNull()
  })
  it('a computed value links to its primary input: that cell\'s page and box, the other inputs listed', () => {
    const p = provenance(NEW, '/contracts/change_abs')
    expect(p).toEqual({ kind: 'derived', pointer: '/contracts/change_abs', page: 2, box: OLD.sources[FAILED].bbox, inputs: DERIVED_FROM['/contracts/change_abs'], raw: OLD.sources['/contracts/change_abs'].raw_text })
    // Without derived_from the value still says computed, with the page the extraction stored and no outline.
    const q = provenance(NEW, '/contracts/change_pct'.replace('contracts', 'tranche_balance'))
    expect(q.kind === 'derived' && [q.page, q.box, q.inputs]).toEqual([2, null, []])
  })
  it('a template value has no page, and page null breaks nothing that reads a page', () => {
    expect(NEW.sources[TEMPLATE_LEAF].page).toBeNull()
    expect(provenance(NEW, TEMPLATE_LEAF)).toEqual({ kind: 'template' })
    expect(findingBoxes(NEW, [TEMPLATE_LEAF], null)).toEqual([])
    expect(findingBoxes(NEW, [TEMPLATE_LEAF], 1)).toEqual([])
    expect(focusBox(NEW, [TEMPLATE_LEAF], 1, 0.1)).toBeUndefined()
    expect(rowBox(NEW, '/financial_ratios/0', 1)).toBeNull()
    // A page-null source that is not marked template has nothing to link to.
    const odd = { ...NEW, sources: { '/x': { page: null, raw_text: 'x' } } } as Extraction
    expect(provenance(odd, '/x')).toEqual({ kind: 'none' })
  })
  it('a row outline is drawn around the read cells only', () => {
    const withDerived = rowBox(NEW, '/contracts', 2)
    const readOnly = rowBox(OLD, '/contracts', 2)
    expect(withDerived).toEqual(readOnly)
  })
  it('reads the read-back result as stored: failed, not verifiable, or nothing to say', () => {
    expect(linkStatus(NEW, FAILED)).toEqual({ state: 'failed', items: [{ pointer: FAILED, note: FAILED_NOTE }] })
    expect(linkStatus(NEW, UNVERIFIABLE)).toEqual({ state: 'not_verifiable', items: [{ pointer: UNVERIFIABLE, note: UNVERIFIABLE_NOTE }] })
    expect(linkStatus(NEW, '/tranche_balance/closing')).toBeNull()
    // verified null on a template or computed value is not "Not verifiable": only a read value is.
    expect(linkStatus(NEW, TEMPLATE_LEAF)).toBeNull()
    // A row: the failed cells under it.
    expect(linkStatus(NEW, '/contracts')?.state).toBe('failed')
    expect(linkStatus(NEW, '/contracts')?.items.map(i => i.pointer).sort()).toEqual(['/contracts/change_abs', '/contracts/change_pct', FAILED].sort())
  })
})

function showValues(ex: Extraction) {
  const onOpen = vi.fn()
  render(
    <EditProvider value={{ mode: 'read', states: new Map(), onEdit: vi.fn() }}>
      <CommentsProvider value={{ threads: [], enabled: true, open: vi.fn() }}>
        <ExtractedValues ex={ex} onOpen={onOpen} />
      </CommentsProvider>
    </EditProvider>,
  )
  return onOpen
}
const kvRow = (label: string, section = 'Contracts') => {
  const sec = screen.getByRole('heading', { name: new RegExp(`^${section}`) }).closest('section') as HTMLElement
  return within(sec).getAllByText(label).map(n => n.closest('.rv-kv__row') as HTMLElement).find(Boolean) as HTMLElement
}

describe('source links: Extracted values (W1)', () => {
  it('a computed value says "computed" and opens its primary input\'s cell, the other inputs in the caption', async () => {
    const onOpen = showValues(NEW)
    const row = kvRow('Change')
    expect(within(row).getByText('computed')).toBeTruthy()
    await userEvent.click(within(row).getByRole('button', { name: 'p. 2: Change, computed, open the page of its primary input' }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({
      page: 2, boxes: [OLD.sources[FAILED].bbox], tone: 'source',
      caption: `Change · computed from ${pointerLabel(NEW.deal, FAILED)}; other inputs: ${pointerLabel(NEW.deal, NEIGHBOUR)}`,
    }))
  })
  it('a template value says "template value" and has no page link', () => {
    render(<SourceRef ex={NEW} pointer={TEMPLATE_LEAF} label="Watch buffer" onOpen={vi.fn()} />)
    expect(screen.getByText('template value')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('a failed link says "Link not verified" with the note on hover and focus; a read value that could not be checked says "Not verifiable"', () => {
    showValues(NEW)
    const mark = within(kvRow('Closing')).getByTestId('link-status')
    expect(mark.textContent).toContain('Link not verified')
    expect(mark.querySelector('.ds-pill__dot')).toBeTruthy()                       // a dot plus the words
    expect(mark.getAttribute('tabindex')).toBe('0')                               // reachable by keyboard
    expect(mark.getAttribute('title')).toBe(FAILED_NOTE)                          // hover
    const tip = document.getElementById(mark.getAttribute('aria-describedby')!)!  // focus: the described-by tooltip
    expect(tip.getAttribute('role')).toBe('tooltip')
    expect(tip.textContent).toBe(FAILED_NOTE)
    expect(/\.rv-ev__marker:hover \.rv-ev__tip, \.rv-ev__marker:focus \.rv-ev__tip \{[^}]*visibility: visible/.test(css)).toBe(true)
    // The page link is still there: the reviewer can open the page and look.
    expect(within(kvRow('Closing')).getByRole('button', { name: 'p. 2: Closing, open source page' })).toBeTruthy()
    const nv = within(kvRow('Interest', 'Balances')).getByTestId('link-status')
    expect(nv.textContent).toContain('Not verifiable')
    expect(nv.getAttribute('title')).toBe(UNVERIFIABLE_NOTE)
    // A verified value carries no status.
    expect(within(kvRow('Opening')).queryByTestId('link-status')).toBeNull()
  })
  it('a table row links to the pages of its read cells only', () => {
    showValues(NEW)
    const table = screen.getByRole('table', { name: 'Roll-forward by month' })
    const aug = within(table).getAllByRole('row').find(r => r.textContent?.startsWith('Aug 2026')) as HTMLElement
    expect(within(aug).getAllByRole('button').filter(b => b.className === 'rv-srclink').map(b => b.textContent)).toEqual(['p. 2', 'p. 4'])
  })
  it('an older extraction renders as before: page chips, no "computed", no "template value", no link status', async () => {
    const onOpen = showValues(OLD)
    expect(screen.queryByText('computed')).toBeNull()
    expect(screen.queryByText('template value')).toBeNull()
    expect(screen.queryByTestId('link-status')).toBeNull()
    await userEvent.click(within(kvRow('Change')).getByRole('button', { name: 'p. 2: Change, open source page' }))
    expect(onOpen).toHaveBeenCalledWith({ page: 2, boxes: [], tone: 'source', caption: 'Change', raw: OLD.sources['/contracts/change_abs'].raw_text })
    await userEvent.click(within(kvRow('Closing')).getByRole('button', { name: 'p. 2: Closing, open source page' }))
    expect(onOpen).toHaveBeenLastCalledWith({ page: 2, boxes: [OLD.sources[FAILED].bbox], tone: 'source', caption: 'Closing', raw: '212' })
    cleanup()
  })
})

// ---- The review page ----

const ID = uploadFx.id
const PATH = `/admin/uploads/queue/${ID}`
const TEMPLATES = {
  // The defaults the API ships (api/app/people.py › DEFAULT_TEMPLATES).
  new_report: 'The {collection_period} settlement report for {deal_name} ({program_name}) is now available in your portal. Covenant summary: {covenant_summary}.',
  correction: 'We have corrected the {collection_period} report for {deal_name}. What changed: {change_list}. Reason: {reason}. The earlier version stays in your history.',
}
const setting = (value: unknown): Setting[] => [
  { key: 'partner_notifications_enabled', value: false, updated_at: null, updated_by: null },
  { key: 'publish_note_templates', value, updated_at: null, updated_by: null },
]
type State = { upload: Upload; findings: unknown[]; extraction: Extraction; settings?: { status?: number; body: unknown } }
function stack(state: State, extra: Parameters<typeof mockApi>[0] = []) {
  return mockApi([
    ...extra,
    on('GET', new RegExp(`^/uploads/${ID}$`), () => ({ body: state.upload })),
    on('GET', new RegExp(`^/uploads/${ID}/findings$`), () => ({ body: state.findings })),
    on('GET', new RegExp(`^/uploads/${ID}/extraction`), () => ({ body: state.extraction })),
    on('GET', new RegExp(`^/uploads/${ID}/recipients$`), () => ({ body: { notified: [], not_notified: [] } })),
    on('GET', new RegExp(`^/uploads/${ID}/(edits|corrections|threads)$`), () => ({ body: [] })),
    on('GET', /^\/settings$/, () => state.settings ?? { body: setting(TEMPLATES) }),
    on('GET', /^\/audit\?upload_id=/, () => ({ body: [] })),
    on('GET', /^\/master\/deals/, () => ({ body: deals })),
    on('GET', /^\/master\/programs/, () => ({ body: programs })),
  ])
}
const show = () => renderPage(<ReviewPage />, { path: PATH, route: '/admin/uploads/queue/:uploadId' })
const card = (id: string) => document.getElementById(`finding-${id}-title`)!.closest('article') as HTMLElement

describe('source links: the review page (W1)', () => {
  it('header: the totals as the extraction wrote them, the failed count linking to the R23 finding', async () => {
    setRole('tao_admin')
    const f23 = r23Finding(NEW)
    stack({ upload: clone(uploadFx) as Upload, findings: [...clone(findingsFx), f23], extraction: NEW })
    show()
    const line = await screen.findByTestId('source-links')
    const l = NEW.meta.source_links!
    expect(l.failed).toBe(3)
    expect(line.textContent).toBe(`Check linksSource links: ${l.verified} of ${l.checked} verified, ${l.failed} failed, ${l.not_verifiable} not verifiable`)
    await screen.findByTestId('link-failures')
    await userEvent.click(within(line).getByRole('button', { name: `${l.failed} failed: go to finding ${LINKS_RULE}` }))
    await waitFor(() => expect(document.activeElement).toBe(card(R23_ID)))
  }, 40000)

  it('header: "n of n verified" when nothing failed, with no link and no "not verifiable" when there is none', async () => {
    setRole('tao_analyst')
    const all = NEW.meta.source_links!.checked
    const ex = { ...NEW, meta: { ...NEW.meta, source_links: { ...NEW.meta.source_links!, verified: all, failed: 0, not_verifiable: 0 } } }
    stack({ upload: clone(uploadFx) as Upload, findings: clone(findingsFx), extraction: ex })
    show()
    const line = await screen.findByTestId('source-links')
    expect(line.textContent).toBe(`VerifiedSource links: ${all} of ${all} verified`)
    expect(within(line).queryByRole('button')).toBeNull()
  }, 40000)

  it('R23 card: the failures as a table (value, page link, stored value, read back, note), not as raw JSON', async () => {
    setRole('tao_admin')
    const f23 = r23Finding(NEW)
    stack({ upload: clone(uploadFx) as Upload, findings: [f23], extraction: NEW })
    show()
    const table = within(await screen.findByTestId('link-failures')).getByRole('table', { name: 'Source links that failed' })
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Value', 'Page', 'Stored value', 'Read back', 'Note'])
    const row = within(table).getAllByRole('row').find(r => r.textContent?.startsWith(pointerLabel(NEW.deal, FAILED))) as HTMLElement
    expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual([pointerLabel(NEW.deal, FAILED), 'p. 2', '212', '217', FAILED_NOTE])
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 3)
    expect(card(R23_ID).textContent).not.toContain('"pointer"')
    expect(within(card(R23_ID)).getByText('Source links verified')).toBeTruthy()
    // The page link opens the viewer on the page the link names, outlining where it points.
    await userEvent.click(within(row).getByRole('button', { name: /^p\. 2: .*open the page the link names$/ }))
    const dlg = await screen.findByRole('dialog', { name: /^Report page 2/ })
    expect(dlg.className).toContain(`ds-dialog--${VIEWER_SIZE}`)
  }, 40000)

  it('a finding card whose page has no outlined field says so under the crop; one with an outline does not', async () => {
    setRole('tao_analyst')
    // The recorded R05 finding (page 2, outlined) and a copy pointed at page 3, where none of its fields has a box.
    const r05 = clone(findingsFx)[0] as unknown as Finding
    const bare = { ...r05, id: '0f05b000-0000-4000-8000-000000000005', source_page: 3 }
    stack({ upload: clone(uploadFx) as Upload, findings: [r05, bare], extraction: NEW })
    show()
    await waitFor(() => expect(within(card(bare.id)).getByTestId('crop-note').textContent).toBe(NOT_OUTLINED))
    expect(NOT_OUTLINED).toBe('Value is on this page, not outlined')
    expect(within(card(r05.id)).queryByTestId('crop-note')).toBeNull()
  }, 40000)

  it('an older extraction: no source-links line; the outlined finding card is as before', async () => {
    setRole('tao_analyst')
    stack({ upload: clone(uploadFx) as Upload, findings: clone(findingsFx), extraction: OLD })
    show()
    await screen.findByRole('heading', { name: /^Contracts/ })
    expect(screen.queryByTestId('source-links')).toBeNull()
    expect(screen.queryByTestId('link-failures')).toBeNull()
    expect(screen.queryByTestId('crop-note')).toBeNull()
  }, 40000)
})

describe('bigger page view (W3)', () => {
  it('the viewer opens in the near-full-window dialog and the page box fills the height that is left', async () => {
    setRole('tao_admin')
    mockApi([])
    render(<PageViewer uploadId={ID} target={{ page: 2 }} pageCount={16} onClose={() => {}} />)
    expect(VIEWER_SIZE).toBe('xl')
    expect(screen.getByRole('dialog').className).toBe('ds-dialog ds-dialog--xl')
    expect(screen.getByTestId('page-viewer').className).toBe('rv-viewer')
    const rule = (sel: string) => new RegExp(`${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
    expect(rule('.rv-viewer')).toContain('flex: 1 1 auto')
    expect(rule('.rv-viewer')).toContain('min-height: 0')
    expect(rule('.rv-viewer__scroll')).toContain('flex: 1 1 auto')
    expect(rule('.rv-viewer__scroll')).not.toContain('max-height')
    expect(css).not.toContain('70vh')
  })
  it('Open page in new tab gives the page image itself, once it has loaded', async () => {
    setRole('tao_admin')
    mockApi([])
    render(<PageViewer uploadId={ID} target={{ page: 2 }} pageCount={16} onClose={() => {}} />)
    expect(screen.queryByTestId('viewer-newtab')).toBeNull()
    const img = await waitFor(() => { const i = document.querySelector<HTMLImageElement>('img[data-dpi="110"]'); if (!i) throw new Error('no image'); return i })
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 2241 })
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 1732 })
    img.dispatchEvent(new Event('load'))
    const link = await screen.findByRole('link', { name: 'Open page in new tab' })
    expect(link.getAttribute('href')).toBe(img.getAttribute('src'))
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })
  it('the finding-card crop is 260 px tall (was 170)', () => {
    expect(CROP_HEIGHT).toBe(260)
    expect(/\.rv-crop \{[^}]*height: 260px/.test(css)).toBe(true)
    expect(/\.rv-cropstate \{[^}]*height: 260px/.test(css)).toBe(true)
    expect(css).not.toContain('170px')
  })
})

// ---- Note to partners (W4, V-08) ----

const publishable = (over: Partial<Upload> = {}): Upload => ({ ...(clone(uploadFx) as Upload), finding_counts: { block: 0, review: 0, note: 0 }, hold: null, draft: null, ...over })
const approveBody = (calls: Call[]) => calls.filter(c => c.method === 'POST' && /\/approve$/.test(c.path)).map(c => c.body)
const openPublish = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Publish to partner…' }))
  const dlg = await screen.findByRole('dialog', { name: 'Publish to partner' })
  return { dlg, note: within(dlg).getByRole('textbox', { name: /Note to partners/ }) as HTMLTextAreaElement }
}
const fill = async (el: HTMLElement, text: string) => { await userEvent.click(el); await userEvent.paste(text) }
const FILLED = `The Aug 2026 settlement report for Moneda Capital Corp. (F-PIL 2.0) is now available in your portal. Covenant summary: 8 OK, 1 Watch, 0 Breach, 0 Available.`

describe('Note to partners: templates are offered, never filled in unasked (W4, V-08)', () => {
  const start = (over: Partial<State> = {}) => {
    setRole('tao_admin')
    const state: State = { upload: publishable(), findings: clone(overrideFx), extraction: OLD, ...over }
    const calls = stack(state, [on('POST', /\/approve$/, () => ({ body: { ...state.upload, status: 'published' } }))])
    show()
    return calls
  }

  it('V-08: the field starts empty; what is typed is what is sent; no template text without Use template', async () => {
    const calls = start()
    const { dlg, note } = await openPublish()
    await within(dlg).findByRole('button', { name: 'Use template' })
    expect(note.value).toBe('')
    expect(within(dlg).getByText('Note to partners (optional)')).toBeTruthy()
    expect(within(dlg).getByText(/Written by you\. Nothing is filled in unless you press Use template\./)).toBeTruthy()
    await fill(note, 'July figures restated on page 4.')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Approve and publish' }))
    await waitFor(() => expect(approveBody(calls)).toHaveLength(1))
    expect(approveBody(calls)[0]).toEqual({ note_to_partners: 'July figures restated on page 4.' })
  }, 40000)

  it('V-08: with nothing typed and Use template not pressed, no note is sent', async () => {
    const calls = start()
    const { dlg } = await openPublish()
    await within(dlg).findByRole('button', { name: 'Use template' })
    await userEvent.click(within(dlg).getByRole('button', { name: 'Approve and publish' }))
    await waitFor(() => expect(approveBody(calls)).toHaveLength(1))
    expect(approveBody(calls)[0]).toEqual({ note_to_partners: null })
  }, 40000)

  it('V-08: Use template fills the field with the new-report template; the request carries exactly the field text', async () => {
    const calls = start()
    const { dlg, note } = await openPublish()
    await userEvent.click(await within(dlg).findByRole('button', { name: 'Use template' }))
    expect(note.value).toBe(FILLED)
    expect(within(dlg).queryByTestId('tpl-open-fields')).toBeNull()
    await userEvent.type(note, ' Call us with questions.')
    const seen = note.value
    await userEvent.click(within(dlg).getByRole('button', { name: 'Approve and publish' }))
    await waitFor(() => expect(approveBody(calls)).toHaveLength(1))
    expect(approveBody(calls)[0]).toEqual({ note_to_partners: seen })
    expect(seen).toBe(FILLED + ' Call us with questions.')
  }, 40000)

  it('a saved draft is shown as it was saved, not replaced by a template', async () => {
    start({ upload: publishable({ draft: { note_to_partners: 'Draft from Tuesday.', notify: {} } }) })
    const { dlg, note } = await openPublish()
    await within(dlg).findByRole('button', { name: 'Use template' })
    expect(note.value).toBe('Draft from Tuesday.')
  }, 40000)

  it('no template set: says so and links a TAO Admin to System settings', async () => {
    start({ settings: { body: setting({ new_report: '', correction: TEMPLATES.correction }) } })
    const { dlg, note } = await openPublish()
    const bar = await within(dlg).findByTestId('tpl-bar')
    expect(bar.textContent).toBe('No note template is set for this. A TAO Admin can add one in System settings.')
    expect(within(bar).getByRole('link', { name: 'System settings' }).getAttribute('href')).toBe('/admin/settings/system')
    expect(within(dlg).queryByRole('button', { name: /^Use template/ })).toBeNull()
    expect(note.value).toBe('')
  }, 40000)

  it('the settings call fails: the dialog says so and still publishes the typed note', async () => {
    const calls = start({ settings: { status: 500, body: { code: 'server_error', message: 'boom' } } })
    const { dlg, note } = await openPublish()
    expect((await within(dlg).findByTestId('tpl-bar')).textContent).toBe('The note templates could not be loaded. You can still write the note.')
    await fill(note, 'Written by hand.')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Approve and publish' }))
    await waitFor(() => expect(approveBody(calls)).toHaveLength(1))
    expect(approveBody(calls)[0]).toEqual({ note_to_partners: 'Written by hand.' })
  }, 40000)

  it('the correction dialog offers the correction template, filled from the rows and the reason; the request carries the field text', async () => {
    setRole('tao_admin')
    const state: State = { upload: { ...(clone(uploadFx) as Upload), status: 'published', published_at: '2026-11-05T16:02:00+00:00', published_version: 1 }, findings: [], extraction: OLD }
    const calls = stack(state, [on('POST', new RegExp(`^/uploads/${ID}/corrections$`), c => ({ body: {
      id: 'c0a1b2c3-0000-4000-8000-000000000001', upload_id: ID, status: 'published', version: 2, edits: [], reason: (c.body as { reason: string }).reason,
      created_at: '2026-11-05T19:20:00+00:00', created_by: 'tao_admin', finding_counts: { block: 0, review: 0, note: 0 } } }))])
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Correct Tranche balance, Closing' }))
    const dlg = await screen.findByRole('dialog', { name: 'Correct a published value' })
    const note = within(dlg).getByRole('textbox', { name: /Note to partners/ }) as HTMLTextAreaElement
    await userEvent.type(within(dlg).getByRole('textbox', { name: 'New value for Tranche balance · closing' }), '15020071.52')
    await fill(within(dlg).getByRole('textbox', { name: /^Reason/ }), 'Servicer confirmed the closing balance by email.')
    expect(note.value).toBe('')
    await userEvent.click(await within(dlg).findByRole('button', { name: 'Use template' }))
    expect(note.value).toBe('We have corrected the Aug 2026 report for Moneda Capital Corp. What changed: Tranche balance · closing: $15,019,971.52 to $15,020,071.52. '
      + 'Reason: Servicer confirmed the closing balance by email. The earlier version stays in your history.')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Correct and re-publish' }))
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && /\/corrections$/.test(c.path))).toBe(true))
    const body = calls.find(c => c.method === 'POST' && /\/corrections$/.test(c.path))!.body as { note_to_partners: string }
    expect(body.note_to_partners).toBe(note.value)
  }, 60000)

  it('lib: which templates are offered, how fields are filled, and what is left in braces', () => {
    const t = noteTemplates(setting(TEMPLATES))
    expect(templatesFor(t, 'publish')).toEqual(['new_report'])
    expect(templatesFor(t, 'correction')).toEqual(['correction'])
    // The setting has no re-issue key: both templates it does have are offered, the correction one first.
    expect(templatesFor(t, 'reissue')).toEqual(['correction', 'new_report'])
    expect(templatesFor({ ...t, reissue: 'Re-issued.' }, 'reissue')).toEqual(['reissue'])
    expect(noteTemplates(setting({ new_report: '  ', correction: 7 }))).toEqual({})
    expect(noteTemplates(undefined)).toEqual({})
    expect(noteTemplates(setting(null))).toEqual({})
    expect(fillTemplate('{deal_name}: {reason} {unknown}', { deal_name: 'Moneda', reason: '' })).toBe('Moneda: {reason} {unknown}')
    expect(fillTemplate('For {deal_name}. Reason: {reason}.', { deal_name: 'Moneda Capital Corp.', reason: 'by email' })).toBe('For Moneda Capital Corp. Reason: by email.')
    expect(openFields('a {reason} b {reason} {change_list}')).toEqual(['{reason}', '{change_list}'])
    expect(covenantSummaryText(OLD.deal)).toBe('8 OK, 1 Watch, 0 Breach, 0 Available')
    expect(covenantSummaryText({})).toBeUndefined()
  })

  it('a field the dialog has no value for stays in braces and is named under the field', () => {
    render(<MemoryRouter><NoteHarness /></MemoryRouter>)
    expect(screen.getByTestId('tpl-open-fields').textContent).toBe('Still in braces: {reason}. Replace it before sending.')
  })
})

import { UseTemplate } from '../components/NoteTemplate'
function NoteHarness() {
  return <UseTemplate open use="correction" fields={{}} note="Reason: {reason}." max={2000} onUse={() => {}} />
}
