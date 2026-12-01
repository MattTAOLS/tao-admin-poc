import { useState, type FormEvent } from 'react'
import { Button, Dialog, Field, Input, SkeletonBlock, StatusPill, Textarea, useToast } from '@/design/components'
import { isApiError } from '@/shell/api'
import { adminApi, type ApiError, type Deal } from './data'
import { useResource } from './hooks'
import {
  CATALOGUE, SOURCE_TEXT, changedLabels, draftOf, groupRows, isChanged, labelError, labelRows, longLabelHint, matchesFilter, rowErrors,
  type DealLabels, type Drafts, type LabelRow,
} from './labels'
import { MIN_REASON } from './MasterDialogs'
import { errorText, formatDateTime } from './ui'

const FORM_ID = 'adm-form-deal-labels'
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Labels of one deal: the names of its table rows and columns (GET / PUT /master/deals/{deal_slug}/labels). The
 * catalogue keys are listed by group; each row shows the standard name and a box for the deal's own name. Only the
 * changed keys are sent, in one PUT, with a reason. `canEdit` false (TAO Analyst): the same list, read only. */
export function DealLabelsDialog({ deal, canEdit, onClose }: { deal: Deal; canEdit: boolean; onClose: () => void }) {
  const res = useResource(() => adminApi.dealLabels(deal.slug), [deal.slug])
  const [saved, setSaved] = useState<DealLabels>()
  const data = saved ?? res.data
  const [drafts, setDrafts] = useState<Drafts>({})
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set([CATALOGUE.keys[0]?.group]))
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** The API's message per row it refused, by key (a 422's `errors[]`, else the keys its message names). */
  const [apiErrors, setApiErrors] = useState<Record<string, string>>({})
  const [savedNote, setSavedNote] = useState<string>()
  const { toast } = useToast()

  const rows = data ? labelRows(data) : []
  const groups = groupRows(rows)
  const changes = changedLabels(rows, drafts)
  const changeCount = Object.keys(changes).length
  const invalid = rows.filter(r => isChanged(r, drafts) && labelError(drafts[r.key]))
  const reasonError = reason.trim().length < MIN_REASON ? `Required, at least ${MIN_REASON} characters.` : undefined
  const filtering = filter.trim() !== ''
  const shownGroups = groups.map(g => ({ ...g, shown: g.rows.filter(r => matchesFilter(r, filter, drafts[r.key])) })).filter(g => g.shown.length > 0)
  const apiRowError = (r: LabelRow) => (r.key in changes ? apiErrors[r.key] : undefined)

  const setDraft = (r: LabelRow, text: string) => { setSavedNote(undefined); setError(undefined); setApiErrors({}); setDrafts(d => ({ ...d, [r.key]: text })) }
  const toggle = (group: string) => setOpen(o => { const n = new Set(o); if (n.has(group)) n.delete(group); else n.add(group); return n })

  const submit = async () => {
    setTouched(true); setSavedNote(undefined)
    if (changeCount === 0) { setError('No name is changed yet.'); return }
    if (invalid.length) {
      setOpen(o => new Set([...o, ...invalid.map(r => r.group)]))
      setError(`${plural(invalid.length, 'name', 'names')} can’t be saved. Fix the marked ${invalid.length === 1 ? 'row' : 'rows'}.`)
      return
    }
    if (reasonError) { setError(undefined); return }
    setBusy(true); setError(undefined); setApiErrors({})
    try {
      const next = await adminApi.putDealLabels(deal.slug, { labels: changes, reason: reason.trim() })
      const note = `${plural(changeCount, 'name', 'names')} changed.`
      setSaved(next); setDrafts({}); setReason(''); setTouched(false); setSavedNote(note)
      toast({ tone: 'ok', title: `Labels saved for ${deal.name}`, message: note })
    } catch (e) {
      const err = e as ApiError
      setError(errorText(err))
      const failed = rowErrors({ message: err.message, errors: isApiError(e) ? e.errors : undefined }, Object.keys(changes))
      setApiErrors(failed)
      // Open the group of every row the API refused, so its message can be seen.
      setOpen(o => new Set([...o, ...rows.filter(r => r.key in failed).map(r => r.group)]))
    } finally { setBusy(false) }
  }

  const footer = canEdit ? (
    <>
      <Button onClick={onClose} disabled={busy}>Close</Button>
      <Button variant="primary" type="submit" form={FORM_ID} loading={busy} disabled={!data}>
        {changeCount ? `Save ${plural(changeCount, 'name', 'names')}` : 'Save'}
      </Button>
    </>
  ) : <Button onClick={onClose}>Close</Button>

  return (
    <Dialog open onClose={onClose} size="lg" dismissable={!busy} title={`Labels · ${deal.name}`} footer={footer}
      description="Names change on the review screen and in the partner portals for this deal. Values and checks are not affected.">
      {!canEdit && <div className="adm-note" role="note">Read only. Only TAO Admin can change labels.</div>}
      {res.error && !data && (
        <div className="adm-note adm-note--warn" role="alert">
          The labels could not be loaded: {errorText(res.error)} <Button size="sm" onClick={res.reload}>Try again</Button>
        </div>
      )}
      {!data && !res.error && <div aria-busy="true"><SkeletonBlock lines={6} /><span className="ds-visually-hidden">Loading labels</span></div>}
      {data && (
        <form id={FORM_ID} className="adm-form" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); if (canEdit) void submit() }}>
          <p className="adm-labels__meta">
            {data.layout ? <>Report layout <code className="adm-mono">{data.layout}</code>.</> : 'No report read for this deal yet, so the default names apply.'}
            {' '}{plural(Object.keys(data.labels).length, 'name', 'names')} of this deal’s own
            {data.updated_at ? `, last changed ${formatDateTime(data.updated_at)}${data.updated_by ? ` by ${data.updated_by}` : ''}.` : '.'}
          </p>
          <div className="adm-labels__tools">
            <Field label="Find a name" className="adm-labels__find">
              <Input type="search" value={filter} onChange={ev => setFilter(ev.target.value)} placeholder="e.g. Opening" />
            </Field>
            <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(groups.map(g => g.group)))}>Open all</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(new Set())}>Close all</Button>
          </div>
          {savedNote && <div className="adm-note" role="status"><b>Saved.</b> {savedNote}</div>}
          {shownGroups.length === 0 && <p className="adm-muted">No name matches “{filter.trim()}”.</p>}
          {shownGroups.map(g => {
            const isOpen = filtering || open.has(g.group)
            const own = g.rows.filter(r => r.own).length
            const changed = g.rows.filter(r => isChanged(r, drafts)).length
            const panelId = 'adm-labels-' + g.group.replace(/\W+/g, '-').toLowerCase()
            return (
              <section key={g.group} className="adm-labels__group" aria-label={g.group}>
                <h3 className="adm-labels__head">
                  <button type="button" className="adm-labels__toggle" aria-expanded={isOpen} aria-controls={panelId} disabled={filtering} onClick={() => toggle(g.group)}>
                    <span className="adm-labels__caret" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                    <span>{g.group}</span>
                    <span className="adm-muted adm-labels__count">
                      {filtering ? `${g.shown.length} of ${g.rows.length} names` : plural(g.rows.length, 'name', 'names')}
                      {own ? ` · ${own} of this deal’s own` : ''}
                    </span>
                  </button>
                  {changed > 0 && <StatusPill tone="blue" size="sm">{changed} changed</StatusPill>}
                </h3>
                {isOpen && (
                  <table className="adm-ba adm-labels__table" id={panelId} aria-label={`${g.group} names`}>
                    <thead><tr>
                      <th scope="col">Standard name</th><th scope="col">This deal’s name</th><th scope="col">Status</th>
                      {canEdit && <th scope="col"><span className="ds-visually-hidden">Reset</span></th>}
                    </tr></thead>
                    <tbody>
                      {g.shown.map(r => {
                        const text = draftOf(r, drafts)
                        const changedRow = isChanged(r, drafts)
                        const rowError = (changedRow ? labelError(text) : undefined) ?? apiRowError(r)
                        const errId = `adm-label-err-${r.key}`
                        const hint = changedRow && !rowError ? longLabelHint(text) : undefined
                        const hintId = `adm-label-hint-${r.key}`
                        return (
                          <tr key={r.key} data-key={r.key}>
                            <th scope="row" className="adm-labels__std">{r.standard}<br /><span className="adm-muted">{SOURCE_TEXT[r.source]}</span></th>
                            <td>
                              <Input value={text} placeholder={r.standard} disabled={!canEdit || busy} aria-label={`Name for ${r.standard} (${r.group})`}
                                aria-invalid={rowError ? true : undefined} aria-describedby={rowError ? errId : hint ? hintId : undefined}
                                onChange={ev => setDraft(r, ev.target.value)} />
                              {rowError && <span className="ds-field__error" id={errId} role="alert">{rowError}</span>}
                              {hint && <span className="adm-hint adm-labels__hint" id={hintId}>{hint}</span>}
                            </td>
                            <td className="adm-nowrap">
                              {changedRow ? <StatusPill tone="blue" size="sm">{text === '' ? 'Reset to standard' : 'Changed'}</StatusPill>
                                : r.own ? <StatusPill tone="ok" size="sm">Own name</StatusPill>
                                : <StatusPill tone="neutral" size="sm">Standard</StatusPill>}
                            </td>
                            {canEdit && (
                              <td>
                                <Button size="sm" variant="ghost" disabled={text === '' || busy} onClick={() => setDraft(r, '')}
                                  aria-label={`Reset ${r.standard} (${r.group})`}>Reset</Button>
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </section>
            )
          })}
          {canEdit && (
            <Field label="Reason" required error={touched && changeCount > 0 && !invalid.length ? reasonError : undefined}
              hint={`At least ${MIN_REASON} characters. Shown in the Platform audit log with the old and new names.`}>
              <Textarea rows={2} value={reason} onChange={ev => setReason(ev.target.value)} />
            </Field>
          )}
          {error && <div className="adm-note adm-note--warn" role="alert">{error}</div>}
        </form>
      )}
    </Dialog>
  )
}
