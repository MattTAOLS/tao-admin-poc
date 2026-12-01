/** Where an extracted value came from: a page of this upload (extraction.sources, keyed by JSON pointer), or an
 * earlier publication (meta.history.carried names the pointers carried over; those have no source entry). */
import { formatPeriod } from '@/design/components'
import type { Extraction, Source } from './types'
import type { Box } from '../components/PageImage'

export type PageRef = { page: number; pointer: string; source: Source }
export type Provenance =
  | { kind: 'pages'; pages: PageRef[] }
  /** Computed from other values (wave F). `page` and `box` are the primary input's cell; `inputs` are JSON pointers,
   * the primary first. page null: nothing to link to. */
  | { kind: 'derived'; pointer: string; page: number | null; box: Box | null; inputs: string[]; raw: string }
  /** A constant from the extraction template: no page was read. */
  | { kind: 'template' }
  | { kind: 'carried'; label: string }
  | { kind: 'none' }

const hasBox = (s: Source | undefined): s is Source & { bbox: number[] } => !!s && Array.isArray(s.bbox) && s.bbox.length === 4
const isNum = (v: unknown): v is number => typeof v === 'number'
/** A cell read from the page. Wave F says so (`kind`); an older extraction has no kind, and there a source with a
 * box is a cell that was read (derived values and template constants were stored without one). */
export const isReadCell = (s: Source) => (s.kind ? s.kind === 'read' : hasBox(s))

export function getPointer(obj: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') return obj
  let cur: unknown = obj
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~')
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

const within = (p: string, prefix: string) => p === prefix || p.startsWith(prefix + '/')

export function carriedLabel(ex: Extraction): string {
  const from = ex.meta?.history?.extended_from
  const m = from ? /(\d{4}-\d{2})/.exec(from) : null
  return m ? `from published ${formatPeriod(m[1])}` : 'from an earlier publication'
}

export function isCarried(ex: Extraction, pointer: string): boolean {
  const carried = ex.meta?.history?.carried ?? []
  return carried.some(c => within(pointer, c) || within(c, pointer))
}

function derivedOf(ex: Extraction, pointer: string, s: Source): Provenance {
  const inputs = s.derived_from ?? []
  const primary = inputs.length ? ex.sources?.[inputs[0]] : undefined
  // The contract puts the primary input's page and bbox on the derived source itself; the input's own entry is the fallback.
  const page = isNum(s.page) ? s.page : primary && isNum(primary.page) ? primary.page : null
  const box = hasBox(s) ? s.bbox : hasBox(primary) && primary.page === page ? primary.bbox : null
  return { kind: 'derived', pointer, page, box: page == null ? null : box, inputs, raw: s.raw_text }
}

/** Provenance of one leaf (exact pointer) or of a row / object.
 * A row lists one entry per page of the cells that were read under it; a computed cell adds no page to its row
 * (tester notes T-03 and T-04: one derived field put a wrong page on the whole row). */
export function provenance(ex: Extraction, pointer: string): Provenance {
  const exact = ex.sources?.[pointer]
  if (exact) {
    if (exact.kind === 'template') return { kind: 'template' }
    if (exact.kind === 'derived') return derivedOf(ex, pointer, exact)
    return isNum(exact.page) ? { kind: 'pages', pages: [{ page: exact.page, pointer, source: exact }] } : { kind: 'none' }
  }
  const under = Object.entries(ex.sources ?? {}).filter(([p, s]) => !!s && within(p, pointer))
  const pagesOf = (list: [string, Source][]) => {
    const byPage = new Map<number, PageRef>()
    for (const [p, s] of list) if (isNum(s.page) && !byPage.has(s.page)) byPage.set(s.page, { page: s.page, pointer: p, source: s })
    return [...byPage.values()].sort((a, b) => a.page - b.page)
  }
  const read = pagesOf(under.filter(([, s]) => isReadCell(s)))
  if (read.length > 0) return { kind: 'pages', pages: read }
  if (under.some(([, s]) => s.kind !== undefined)) {
    // Wave F, and no cell of the row was read: it is computed (link to the first computed cell's primary input) or a template row.
    const d = under.find(([, s]) => s.kind === 'derived')
    if (d) return derivedOf(ex, d[0], d[1])
    if (under.some(([, s]) => s.kind === 'template')) return { kind: 'template' }
  } else {
    // An older extraction with no outlined cell under the row: its pages as stored, so the row keeps a link.
    const all = pagesOf(under)
    if (all.length > 0) return { kind: 'pages', pages: all }
  }
  if (isCarried(ex, pointer)) return { kind: 'carried', label: carriedLabel(ex) }
  return { kind: 'none' }
}

/** What the read-back (rule R23) said about a value's link, or about the links of the cells under a row. Only what
 * the extraction stored: `verified` false is a failed link; null on a read cell could not be checked. null when
 * there is nothing to say (verified, or an extraction from before wave F). */
export type LinkStatus = { state: 'failed' | 'not_verifiable'; items: { pointer: string; note: string | null }[] }
export function linkStatus(ex: Extraction, pointer: string): LinkStatus | null {
  const exact = ex.sources?.[pointer]
  const list: [string, Source][] = exact ? [[pointer, exact]] : Object.entries(ex.sources ?? {}).filter(([p, s]) => !!s && within(p, pointer))
  const items = (l: [string, Source][]) => l.map(([p, s]) => ({ pointer: p, note: s.verify_note ?? null }))
  const failed = list.filter(([, s]) => s.verified === false)
  if (failed.length > 0) return { state: 'failed', items: items(failed) }
  const unknown = list.filter(([, s]) => s.kind === 'read' && s.verified === null)
  if (unknown.length > 0) return { state: 'not_verifiable', items: items(unknown) }
  return null
}

/** One outline around a whole row: the union of the boxes of every cell read under `pointer` on `page`, padded a
 * little so a row of small print is easy to see. A computed cell carries its input's box, which can sit elsewhere on
 * the page, so it is left out. null when no cell has a box on that page. A lookup for display. */
export function rowBox(ex: Extraction, pointer: string, page: number, pad = 2): Box | null {
  let b: Box | null = null
  for (const [p, s] of Object.entries(ex.sources ?? {})) {
    if (!within(p, pointer) || !s || s.page !== page || !hasBox(s) || !isReadCell(s)) continue
    b = b ? [Math.min(b[0], s.bbox[0]), Math.min(b[1], s.bbox[1]), Math.max(b[2], s.bbox[2]), Math.max(b[3], s.bbox[3])] : [...s.bbox]
  }
  return b && [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]
}

/** The bboxes on `page` for a finding's fields (JSON pointers into deal; `master:` / `prior:` pointers are skipped). */
export function findingBoxes(ex: Extraction | undefined, fields: string[] | undefined, page: number | null | undefined): Box[] {
  if (!ex || !fields || page == null) return []
  const out: Box[] = []
  for (const f of fields) {
    if (!f.startsWith('/')) continue
    const s = ex.sources?.[f]
    if (s && s.page === page && hasBox(s)) out.push(s.bbox)
  }
  return out
}

/** The box to centre a crop on: the field whose extracted value is the finding's report value (the figure the
 * reviewer is checking), else the first box. A lookup for display; nothing is recomputed. */
export function focusBox(ex: Extraction | undefined, fields: string[] | undefined, page: number | null | undefined, reportValue: unknown): Box | undefined {
  if (!ex || !fields || page == null) return undefined
  let first: Box | undefined
  for (const f of fields) {
    if (!f.startsWith('/')) continue
    const s = ex.sources?.[f]
    if (!s || s.page !== page || !hasBox(s)) continue
    first ??= s.bbox
    if (reportValue !== undefined && reportValue !== null && getPointer(ex.deal, f) === reportValue) return s.bbox
  }
  return first
}

/** Rule R23 "Source links verified" (contracts/rules.yaml). */
export const LINKS_RULE = 'R23'

/** The values a finding is about. For most rules that is `fields`. R23's `fields` is the rule's declared field
 * (`meta:/source_links`), the same on every finding; the values whose link failed are context.failures[].pointer. */
export function findingPointers(f: { rule_id?: string; fields?: string[]; context?: Record<string, unknown> | null }): string[] {
  const fields = f.fields ?? []
  const failures = f.rule_id === LINKS_RULE ? f.context?.failures : undefined
  if (!Array.isArray(failures)) return fields
  const failing = failures.map(x => (x as { pointer?: unknown } | null)?.pointer).filter((p): p is string => typeof p === 'string')
  return [...new Set([...fields, ...failing])]
}
