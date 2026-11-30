/** Labels per deal (wave F, tester decision 1): the catalogue from contracts/labels.json and the pure helpers of the
 * Labels dialog. The catalogue file is read as text (`?raw`, the way rules.yaml is) and parsed here, so the group names
 * and default names are not repeated in the web app. */
import raw from '@contracts/labels.json?raw'

export type LabelKey = { key: string; group: string; default: string; layouts?: Record<string, string> }
export type LabelCatalogue = { max_length: number; keys: LabelKey[] }
export const CATALOGUE: LabelCatalogue = JSON.parse(raw)

/** GET / PUT /master/deals/{deal_slug}/labels. */
export type DealLabels = {
  deal_slug: string
  /** Layout of the deal's latest extraction; null when the deal has none. */
  layout: string | null
  /** The deal's own labels only. */
  labels: Record<string, string>
  /** Every catalogue key with the name shown. */
  effective: Record<string, string>
  updated_at?: string | null
  updated_by?: string | null
}
export type LabelsChange = { labels: Record<string, string | null>; reason: string }

export type LabelRow = {
  key: string; group: string
  /** The name without a label of the deal's own: the layout's name if the catalogue has one, else the default. */
  standard: string
  source: 'layout' | 'default'
  /** The deal's own label as saved, '' when it has none. */
  own: string
}
export const SOURCE_TEXT: Record<LabelRow['source'], string> = { layout: 'Report layout name', default: 'Default name' }

export function labelRows(d: Pick<DealLabels, 'layout' | 'labels'>, cat: LabelCatalogue = CATALOGUE): LabelRow[] {
  return cat.keys.map(k => {
    const layoutName = d.layout ? k.layouts?.[d.layout] : undefined
    return { key: k.key, group: k.group, standard: layoutName ?? k.default, source: layoutName ? 'layout' : 'default', own: d.labels[k.key] ?? '' }
  })
}

/** Groups in catalogue order. */
export function groupRows(rows: LabelRow[]): { group: string; rows: LabelRow[] }[] {
  const out: { group: string; rows: LabelRow[] }[] = []
  for (const r of rows) {
    const g = out.find(x => x.group === r.group)
    if (g) g.rows.push(r); else out.push({ group: r.group, rows: [r] })
  }
  return out
}

/** Text filter over the names of a row: the standard name, the saved label and what is typed now. */
export function matchesFilter(r: LabelRow, q: string, draft?: string) {
  const s = q.trim().toLowerCase()
  return !s || [r.standard, r.own, draft ?? ''].some(v => v.toLowerCase().includes(s))
}

/** The typed text of the rows the admin touched, by key. An untouched row is not in the map. */
export type Drafts = Record<string, string>
export const draftOf = (r: LabelRow, drafts: Drafts) => drafts[r.key] ?? r.own
/** Changed in this session: the text differs from what is saved (spaces at the ends do not count). */
export const isChanged = (r: LabelRow, drafts: Drafts) => r.key in drafts && (drafts[r.key].trim() !== r.own || (drafts[r.key] !== '' && drafts[r.key].trim() === ''))

/** Why a typed name cannot be sent. An empty box is fine: it means the standard name. */
export function labelError(text: string, max = CATALOGUE.max_length): string | undefined {
  if (text === '') return undefined
  const t = text.trim()
  if (!t) return 'A name can’t be only spaces. Type a name, or use Reset.'
  if (t.length > max) return `Too long: ${t.length} characters, the limit is ${max}.`
  return undefined
}

/** The PUT body's `labels`: only the changed keys; an emptied box sends null (back to the standard name). */
export function changedLabels(rows: LabelRow[], drafts: Drafts): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const r of rows) if (isChanged(r, drafts)) out[r.key] = drafts[r.key].trim() || null
  return out
}
