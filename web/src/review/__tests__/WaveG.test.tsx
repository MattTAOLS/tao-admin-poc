// @vitest-environment jsdom
/** Wave G: R23 with a stable `fields` (the failing links are context.failures), and the R24 finding card.
 * Fixtures: fixtures/wave-f.ts (the recorded Moneda extraction with the wave F source fields) and
 * fixtures/income-split.ts (the same extraction with August's Interest split into parts). */
import { describe, it, expect } from 'vitest'
import { screen, within } from '@testing-library/react'
import { mockApi, on, renderPage, setRole, clone } from './helpers'
import { formatCurrency } from '@/design/components'
import ReviewPage, { linkFailures } from '../ReviewPage'
import { findingPointers } from '../lib/provenance'
import { pointerLabel } from '../lib/corrections'
import { readableContext } from '../lib/format'
import { rulesReading } from '../lib/edits'
import type { Extraction, Upload } from '../lib/types'
import uploadFx from './fixtures/upload-moneda.json'
import deals from './fixtures/deals.json'
import programs from './fixtures/programs.json'
import { FAILED, R23_ID, r23Finding, waveFExtraction } from './fixtures/wave-f'
import { ALL_PERIODS, THREE_PARTS, splitExtraction } from './fixtures/income-split'

const NEW = waveFExtraction()
const ID = uploadFx.id
const PATH = `/admin/uploads/queue/${ID}`

function stack(state: { findings: unknown[]; extraction: Extraction }) {
  return mockApi([
    on('GET', new RegExp(`^/uploads/${ID}$`), () => ({ body: clone(uploadFx) as Upload })),
    on('GET', new RegExp(`^/uploads/${ID}/findings$`), () => ({ body: state.findings })),
    on('GET', new RegExp(`^/uploads/${ID}/extraction`), () => ({ body: state.extraction })),
    on('GET', new RegExp(`^/uploads/${ID}/(edits|corrections|threads)$`), () => ({ body: [] })),
    on('GET', /^\/audit\?upload_id=/, () => ({ body: [] })),
    on('GET', /^\/master\/deals$/, () => ({ body: deals })),
    on('GET', /^\/master\/programs/, () => ({ body: programs })),
  ])
}
const show = () => renderPage(<ReviewPage />, { path: PATH, route: '/admin/uploads/queue/:uploadId' })
const card = (id: string) => document.getElementById(`finding-${id}-title`)!.closest('article') as HTMLElement

describe('R23 with a stable `fields`', () => {
  it('the failing values come from context.failures, not from `fields`', () => {
    const f23 = r23Finding(NEW)
    expect(f23.fields).toEqual(['meta:/source_links'])
    expect(findingPointers(f23)).toEqual(['meta:/source_links', ...linkFailures(f23)!.map(x => x.pointer)])
    expect(findingPointers(f23)).toContain(FAILED)
    // Another rule's finding is read by `fields` alone, whatever its context holds.
    expect(findingPointers({ rule_id: 'R05', fields: ['/a'], context: { failures: [{ pointer: '/b' }] } })).toEqual(['/a'])
    expect(findingPointers({ rule_id: 'R23', context: null })).toEqual([])
    expect(findingPointers({ rule_id: 'R23', fields: ['meta:/source_links'], context: { failures: 'none' } })).toEqual(['meta:/source_links'])
  })

  it('editing a value whose link failed names R23 among the rules that read it', () => {
    const f23 = r23Finding(NEW)
    expect(rulesReading([f23], FAILED)).toEqual(['R23'])
    expect(rulesReading([f23], '/tranche_balance/opening')).toEqual([])
  })

  it('the card lists every failure, and with a page on the finding the crop outlines the failing value', async () => {
    setRole('tao_analyst')
    const f23 = { ...r23Finding(NEW), source_page: NEW.sources[FAILED].page }
    stack({ findings: [f23], extraction: NEW })
    show()
    const failures = await screen.findByTestId('link-failures')
    expect(within(failures).getAllByRole('row')).toHaveLength(1 + NEW.meta.source_links!.failed)
    expect(within(card(R23_ID)).queryByTestId('crop-note')).toBeNull()
    expect(card(R23_ID).textContent).not.toContain('"pointer"')
  }, 40000)
})

describe('R24 "Income parts add up to interest"', () => {
  it('the card lists the parts by name, with no raw pointer and no JSON', async () => {
    // August's Interest split in two parts that leave 704.51 of it unexplained (the third part of THREE_PARTS).
    const parts = { interest_collections: THREE_PARTS.interest_collections, prepayment_penalties: THREE_PARTS.prepayment_penalties }
    const ex = splitExtraction(ALL_PERIODS, parts)
    const interest = (ex.deal as { tranche_balance: { interest: number } }).tranche_balance.interest
    const computed = parts.interest_collections + parts.prepayment_penalties
    const difference = THREE_PARTS.other_interest
    const id = '0f24a000-0000-4000-8000-000000000024'
    const f24 = {
      id, extraction_id: ex.id, rule_id: 'R24', layer: 'arithmetic', severity: 'review', status: 'open', resolution: null, unit: 'currency',
      message: `Income parts add up to ${computed}, the object says interest ${interest}; difference ${difference}`,
      fields: ['/tranche_balance/interest', '/tranche_balance/interest_collections', '/tranche_balance/prepayment_penalties', '/tranche_balance/other_interest'],
      source_page: ex.sources['/tranche_balance/interest'].page,
      context: { computed, interest, difference,
        parts: { '/tranche_balance/interest_collections': parts.interest_collections, '/tranche_balance/prepayment_penalties': parts.prepayment_penalties } },
    }
    setRole('tao_analyst')
    stack({ findings: [f24], extraction: ex })
    show()
    await screen.findByRole('heading', { name: /^Contracts/ })
    const c = card(id)
    expect(within(c).getByText('Income parts add up to interest')).toBeTruthy()
    const ctx = c.querySelector('.ds-finding__ctx') as HTMLElement
    const terms = [...ctx.querySelectorAll('dt')].map(x => x.textContent)
    expect(terms).toEqual(['Computed', 'Interest', 'Difference',
      pointerLabel(ex.deal, '/tranche_balance/interest_collections'), pointerLabel(ex.deal, '/tranche_balance/prepayment_penalties')])
    expect(terms[3]).toBe('Tranche balance · interest collections')
    expect(ctx.textContent).not.toMatch(/[{}"]|\/tranche_balance|Parts/)
    expect([...ctx.querySelectorAll('dd')].map(x => x.textContent))
      .toEqual([computed, interest, difference, parts.interest_collections, parts.prepayment_penalties].map(v => formatCurrency(v)))
  }, 40000)

  it('readableContext: flat keys pass through; a list of parts and a part that repeats a key are both listed', () => {
    const label = (p: string) => pointerLabel(NEW.deal, p)
    const flat = { computed: 1, interest: 2, difference: 1, interest_collections: 1, prepayment_penalties: 0 }
    expect(readableContext(flat, label)).toEqual(flat)
    expect(readableContext(undefined, label)).toBeUndefined()
    expect(readableContext({ interest: 2, parts: [{ pointer: '/tranche_balance/other_interest', value: null }] }, label))
      .toEqual({ interest: 2, [label('/tranche_balance/other_interest')]: null })
    expect(readableContext({ interest: 2, parts: { interest: 2 } }, label)).toEqual({ interest: 2, 'interest (part)': 2 })
    // A `parts` that is neither shape is left for the card as it is.
    expect(readableContext({ parts: 3 }, label)).toEqual({ parts: 3 })
  })
})
