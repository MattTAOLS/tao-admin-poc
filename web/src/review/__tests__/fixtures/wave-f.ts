/** Wave F fixtures: the recorded Moneda Aug 2026 extraction (extraction-moneda.json, from before wave F) with the
 * new source fields of contracts/extraction.schema.json added. No financial number is changed or made up:
 * - kind follows what the old extraction already said in raw_text ("derived: ...", "template: ...", else a read cell);
 * - a template constant loses its page (null), as the contract says;
 * - three computed values name their inputs (derived_from) and carry the primary input's page and box;
 * - one read cell fails the read-back: /contracts/closing (stored 212) reads back "217", which is the text of the
 *   neighbouring cell /contracts/opening on the same page. The two values computed from it fail with it;
 * - one read cell could not be checked: /tranche_balance/interest.
 * meta.source_links and the R23 finding are counted from the sources built here, in the shapes of the contract. */
import type { Extraction, Finding, LinkFailure, Source, SourceLinks } from '../../lib/types'
import extractionFx from './extraction-moneda.json'

export const FAILED = '/contracts/closing'
export const NEIGHBOUR = '/contracts/opening'
export const FAILED_NOTE = 'the box is on the neighbouring cell'
export const UNVERIFIABLE = '/tranche_balance/interest'
export const UNVERIFIABLE_NOTE = 'no text layer'
export const TEMPLATE_LEAF = '/watch_buffer_pct'
/** Computed values and their inputs, the primary input (the cell a reviewer would check) first. */
export const DERIVED_FROM: Record<string, string[]> = {
  '/contracts/change_abs': ['/contracts/closing', '/contracts/opening'],
  '/contracts/change_pct': ['/contracts/closing', '/contracts/opening'],
  '/tranche_balance/change_abs': ['/tranche_balance/closing', '/tranche_balance/opening'],
  '/program/program_utilization_pct': ['/program/program_amount', '/program/program_limit'],
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

export function oldExtraction(): Extraction {
  return clone(extractionFx) as unknown as Extraction
}

export function waveFExtraction(): Extraction {
  const ex = oldExtraction()
  const old = ex.sources
  const out: Record<string, Source> = {}
  for (const [ptr, s] of Object.entries(old)) {
    const boxed = Array.isArray(s.bbox) && s.bbox.length === 4
    if (s.raw_text.startsWith('template:')) out[ptr] = { ...s, kind: 'template', page: null, bbox: null, verified: null, read_back: null, verify_note: 'template value' }
    else if (s.raw_text.startsWith('derived:')) {
      const from = DERIVED_FROM[ptr] ?? []
      const primary = from.length ? old[from[0]] : undefined
      const broken = from.includes(FAILED)
      out[ptr] = { ...s, kind: 'derived', derived_from: from, page: primary?.page ?? s.page, bbox: primary?.bbox ?? null,
        verified: broken ? false : true, read_back: null, verify_note: broken ? `input ${FAILED} is not verified` : null }
    }
    else if (!boxed) out[ptr] = { ...s, kind: 'read', verified: null, read_back: null, verify_note: 'no bbox' }
    else out[ptr] = { ...s, kind: 'read', verified: true, read_back: s.raw_text, verify_note: null }
  }
  out[FAILED] = { ...out[FAILED], verified: false, read_back: old[NEIGHBOUR].raw_text, verify_note: FAILED_NOTE }
  out[UNVERIFIABLE] = { ...out[UNVERIFIABLE], verified: null, read_back: null, verify_note: UNVERIFIABLE_NOTE }
  const all = Object.values(out)
  const links: SourceLinks = {
    template: all.filter(s => s.kind === 'template').length,
    checked: all.filter(s => s.kind !== 'template').length,
    verified: all.filter(s => s.verified === true).length,
    failed: all.filter(s => s.verified === false).length,
    not_verifiable: all.filter(s => s.kind !== 'template' && s.verified === null).length,
  }
  return { ...ex, sources: out, meta: { ...ex.meta, source_links: links } }
}

export const R23_ID = '0f23a000-0000-4000-8000-000000000023'
/** contracts/rules.yaml R23: review severity, one finding, context.failures = {pointer, page, value, read_back, note}. */
export function r23Finding(ex: Extraction): Finding {
  const links = ex.meta.source_links!
  const get = (ptr: string) => ptr.split('/').slice(1).reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], ex.deal)
  const failures: LinkFailure[] = Object.entries(ex.sources).filter(([, s]) => s.verified === false)
    .map(([pointer, s]) => ({ pointer, page: s.page, stored_value: get(pointer), read_back: s.read_back ?? null, note: s.verify_note ?? null }))
  return {
    id: R23_ID, extraction_id: ex.id, rule_id: 'R23', layer: 'reasonableness', severity: 'review', status: 'open', resolution: null,
    message: `${links.failed} of ${links.checked} source links do not land on their value on the page; first: ${failures[0].pointer}`,
    fields: ['meta:/source_links'], source_page: null,
    context: { failures },
  } as Finding
}
