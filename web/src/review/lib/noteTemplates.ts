/** The "Note to partners" templates a TAO Admin keeps in System settings (contracts/openapi.yaml › Setting,
 * key publish_note_templates: {new_report, correction}). The dialogs offer them; they never fill the field unasked. */
import type { Setting } from './types'

export const TEMPLATES_KEY = 'publish_note_templates'
export const SETTINGS_PATH = '/admin/settings/system'
/** Template text by key, as stored. Only keys that hold text are kept. */
export type NoteTemplates = Record<string, string>
/** Which note is being written: a first publish, a corrected re-issue of a published period, or a correction. */
export type NoteUse = 'publish' | 'reissue' | 'correction'

const LABEL: Record<string, string> = { new_report: 'new report', correction: 'correction', reissue: 're-issue', re_issue: 're-issue' }
export const templateLabel = (key: string) => LABEL[key] ?? key.replace(/_/g, ' ')

/** The templates out of GET /settings. Anything that is not text (or is blank) is left out. */
export function noteTemplates(settings: Setting[] | undefined): NoteTemplates {
  const v = settings?.find(s => s.key === TEMPLATES_KEY)?.value
  const out: NoteTemplates = {}
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === 'string' && t.trim()) out[k] = t
  }
  return out
}

/** The keys to offer, from the keys the setting really has. First publish: new_report. Correction: correction.
 * Re-issue: a re-issue template if the setting has one; the contract has none today, so the correction and the
 * new-report templates are both offered and the reviewer picks. */
export function templatesFor(t: NoteTemplates, use: NoteUse): string[] {
  const want = use === 'publish' ? ['new_report'] : use === 'correction' ? ['correction']
    : ('reissue' in t || 're_issue' in t) ? ['reissue', 're_issue'] : ['correction', 'new_report']
  return want.filter(k => k in t)
}

/** Fills {field} with the value the dialog has; a field it has no value for stays in braces for the reviewer.
 * A value that ends in a full stop, in front of the template's own full stop, gives one full stop ("Corp." + "."). */
export function fillTemplate(template: string, fields: Record<string, string | null | undefined>): string {
  return template.replace(/\{([a-z_]+)\}(\.?)/g, (m, k: string, dot: string) => {
    const v = fields[k]
    if (typeof v !== 'string' || !v.trim()) return m
    return v.trim() + (dot && v.trim().endsWith('.') ? '' : dot)
  })
}

/** Fields still in braces in a note, e.g. ["{reason}"]. */
export function openFields(note: string): string[] {
  return [...new Set(note.match(/\{[a-z_]+\}/g) ?? [])]
}

const STATUS_WORD: Record<string, string> = { OK: 'OK', WATCH: 'Watch', BREACH: 'Breach', AVAILABLE: 'Available' }
/** {covenant_summary}: the extracted deal's covenant_summary counts in words, "14 OK, 1 Watch". Shown as extracted. */
export function covenantSummaryText(deal: Record<string, unknown> | undefined): string | undefined {
  const s = deal?.covenant_summary
  if (!s || typeof s !== 'object') return undefined
  const parts = Object.entries(s as Record<string, unknown>).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${v} ${STATUS_WORD[k] ?? k}`)
  return parts.length ? parts.join(', ') : undefined
}
