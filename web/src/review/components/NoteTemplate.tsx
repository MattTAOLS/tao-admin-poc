import { Link } from 'react-router-dom'
import { Button } from '@/design/components'
import { access, reviewApi } from '../lib/api'
import { useLoad } from '../lib/useLoad'
import { SETTINGS_PATH, fillTemplate, noteTemplates, openFields, templateLabel, templatesFor, type NoteUse } from '../lib/noteTemplates'

export const NOTE_HINT = 'Written by you. Nothing is filled in unless you press Use template.'

/** "Use template" for a Note to partners field: reads publish_note_templates (System settings) and, when pressed,
 * hands back the template with the fields the dialog knows filled in. It never fills the field by itself: a reviewer
 * who skims would send boilerplate. If the settings cannot be read, it says so and the note can still be written. */
export function UseTemplate({ open, use, fields, note, max, disabled, onUse }: {
  open: boolean; use: NoteUse
  /** Values for the fields in braces: deal_name, collection_period, program_name, covenant_summary, change_list, reason. */
  fields: Record<string, string | null | undefined>
  /** The field's text now: fields still in braces are named so they are not sent by mistake. */
  note: string; max: number; disabled?: boolean
  onUse: (text: string) => void
}) {
  const load = useLoad(() => reviewApi.settings(), [open], open)
  if (!open) return null
  const left = openFields(note)
  const braces = left.length > 0 && <span className="rv-hint rv-warnline" role="status" data-testid="tpl-open-fields">Still in braces: {left.join(' ')}. Replace {left.length === 1 ? 'it' : 'them'} before sending.</span>
  if (load.error != null && !load.data) return <div className="rv-tplbar" data-testid="tpl-bar"><span className="rv-hint">The note templates could not be loaded. You can still write the note.</span>{braces}</div>
  if (!load.data) return braces ? <div className="rv-tplbar" data-testid="tpl-bar">{braces}</div> : null
  const all = noteTemplates(load.data)
  const keys = templatesFor(all, use)
  return (
    <div className="rv-tplbar" data-testid="tpl-bar">
      {keys.length === 0
        ? <span className="rv-hint">No note template is set for this.{access().admin && <> A TAO Admin can add one in <Link to={SETTINGS_PATH}>System settings</Link>.</>}</span>
        : <>
          {keys.map(k => <Button key={k} size="sm" disabled={disabled} onClick={() => onUse(fillTemplate(all[k], fields).slice(0, max))}>{keys.length === 1 ? 'Use template' : `Use template: ${templateLabel(k)}`}</Button>)}
          <span className="rv-hint">Replaces the text in the field with the template from System settings. You can edit it before sending.</span>
        </>}
      {braces}
    </div>
  )
}
