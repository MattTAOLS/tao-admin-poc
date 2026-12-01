import { Fragment, memo, useId, useState, type ReactNode } from 'react'
import { Card, CovenantPill, DataTable, StatusPill, formatPeriod, type Column } from '@/design/components'
import type { Extraction } from '../lib/types'
import { getPointer, linkStatus, provenance, rowBox } from '../lib/provenance'
import { pointerLabel } from '../lib/corrections'
import { byFormat, count, covenantValue, money, pct, ratio, text, yesNo } from '../lib/format'
import { dealName, labelsFor } from '../lib/labels'
import { useDealLabels } from '../lib/dealLabels'
import { shownValue } from '../lib/edits'
import type { ViewerTarget } from './PageImage'
import { EditableValue, useEdits } from './EditValue'
import { CommentButton } from './Comments'

type Open = (t: ViewerTarget) => void
type Fmt = (v: unknown) => ReactNode

const NO_NOTE = 'no reason recorded'
/** What the read-back said about a value's link (or a row's links): "Link not verified" when it failed, "Not
 * verifiable" when a read value could not be checked. The reason the extraction stored shows on hover and on focus.
 * Nothing is rendered for a verified link or for an extraction from before wave F. */
export function LinkStatusMark({ ex, pointer }: { ex: Extraction; pointer: string }) {
  const tipId = useId()
  const names = useDealLabels()
  const st = linkStatus(ex, pointer)
  if (!st) return null
  const failed = st.state === 'failed'
  const own = st.items.length === 1 && st.items[0].pointer === pointer
  const MAX = 4
  const lines = st.items.slice(0, MAX).map(i => (own ? '' : `${pointerLabel(ex.deal, i.pointer, names)}: `) + (i.note ?? NO_NOTE))
  const tip = (own ? '' : `${st.items.length} value${st.items.length === 1 ? '' : 's'}. `) + lines.join('; ')
    + (st.items.length > MAX ? `; and ${st.items.length - MAX} more` : '')
  return (
    <span className="rv-ev__marker rv-linkstate" tabIndex={0} aria-describedby={tipId} title={tip} data-testid="link-status">
      <StatusPill tone={failed ? 'warn' : 'neutral'} size="sm">{failed ? 'Link not verified' : 'Not verifiable'}</StatusPill>
      <span role="tooltip" id={tipId} className="rv-ev__tip">{tip}</span>
    </span>
  )
}

/** Page link(s) for a value or a row; "computed" with a link to the primary input for a derived value; "template
 * value" for a template constant; "from published <period>" for months carried from an earlier publication. */
export function SourceRef({ ex, pointer, label, onOpen }: { ex: Extraction; pointer: string; label: string; onOpen: Open }) {
  const deal = useDealLabels()
  const p = provenance(ex, pointer)
  if (p.kind === 'carried') return <span className="rv-carried">{p.label}</span>
  if (p.kind === 'none') return <span className="rv-carried">no source</span>
  const mark = <LinkStatusMark ex={ex} pointer={pointer} />
  if (p.kind === 'template') return <span className="rv-src rv-src--note">{mark}<span className="rv-carried">template value</span></span>
  if (p.kind === 'derived') {
    const { page, box, raw } = p
    const names = p.inputs.map(i => pointerLabel(ex.deal, i, deal))
    const caption = names.length === 0 ? `${label} · computed`
      : `${label} · computed from ${names[0]}${names.length > 1 ? `; other inputs: ${names.slice(1).join(', ')}` : ''}`
    return (
      <span className="rv-src rv-src--note">
        {mark}
        <span className="rv-carried">computed</span>
        {page != null && (
          <button type="button" className="rv-srclink" title={names.length ? `Computed from ${names[0]}` : raw}
            aria-label={`p. ${page}: ${label}, computed, open the page of its primary input`}
            onClick={() => onOpen({ page, boxes: box ? [box] : [], tone: 'source', caption, raw, outlined: 'the primary input this value is computed from' })}>
            <span className="rv-srclink__chip">p. {page}</span>
          </button>
        )}
      </span>
    )
  }
  return (
    <span className="rv-src">
      {mark}
      {p.pages.map(({ page, source, pointer: ptr }) => (
        <button key={page} type="button" className="rv-srclink" title={source.raw_text}
          aria-label={`p. ${page}: ${label}, open source page`}
          onClick={() => {
            // A value: its own box. A row (a table line or a group of fields): one outline around all its fields on that page.
            const own = ptr === pointer && Array.isArray(source.bbox) && source.bbox.length === 4 ? source.bbox : null
            const box = own ?? (ptr === pointer ? null : rowBox(ex, pointer, page))
            onOpen({ page, boxes: box ? [box] : [], tone: 'source', caption: label, raw: ptr === pointer ? source.raw_text : undefined })
          }}>
          <span className="rv-srclink__chip">p. {page}</span>
        </button>
      ))}
    </span>
  )
}

/** The pointers a filter keeps (Correct a value: the search field); null or absent shows everything. */
export type Only = ReadonlySet<string> | null

/** `part`: a component of the row above it (Interest and its parts). Listed only when the extraction holds a value
 * for it (or it carries an edit), indented, with `part` as the prefix ("of which"). */
type KvItem = { label: string; ptr: string; fmt: Fmt; part?: string } | { group: string }

function Kv({ ex, items, onOpen, only }: { ex: Extraction; items: KvItem[]; onOpen: Open; only?: Only }) {
  const { states } = useEdits()
  const held = (i: { ptr: string; part?: string }) => {
    const v = getPointer(ex.deal, i.ptr)
    return i.part ? v != null || states.has(i.ptr) : v !== undefined
  }
  const present = items.filter(i => 'group' in i || (held(i) && (!only || only.has(i.ptr))))
  // Drop a group heading with nothing under it.
  const rows = present.filter((i, n) => !('group' in i) || (present[n + 1] && !('group' in present[n + 1])))
  let group = ''
  return (
    <div className="rv-kv">
      {rows.map((i, n) => {
        if ('group' in i) { group = i.group; return <div key={'g' + n} className="rv-kv__group">{i.group}</div> }
        const name = group ? `${group}, ${i.label}` : i.label
        return (
          <div key={i.ptr} className={i.part ? 'rv-kv__row rv-kv__row--part' : 'rv-kv__row'} data-testid={i.part ? 'kv-part' : undefined}>
            <span className="rv-kv__label">{i.part && <span className="rv-kv__of">{i.part} </span>}{i.label}</span>
            <span className="rv-kv__value"><EditableValue ex={ex} pointer={i.ptr} label={name} fmt={i.fmt} /></span>
            <SourceRef ex={ex} pointer={i.ptr} label={name} onOpen={onOpen} />
            <CommentButton anchor={{ pointer: i.ptr }} label={name} compact />
          </div>
        )
      })}
    </div>
  )
}

type Row = Record<string, unknown> & { __i: number }
/** `fmtRow` formats a value that needs its row (a ratio's format); numeric columns get the edit control.
 * `optional`: a key only some report layouts print (F-PIL and the MOVE Trust servicers name their loss and ratio
 * columns differently). The column is shown when a row of this extraction holds a value for it, so each table shows
 * exactly what was extracted and no column is all dashes. `optional: 'flag'` shows a yes/no column only when a row says yes.
 * `optional: 'nonzero'` (Roll-forward): shown only when a row holds a value other than zero. Null, absent and 0 all
 * count as empty, because the extraction writes sourced zeros for Charge-off and Upward adjustment on layouts that print
 * one signed adjustment column. A column hidden while a row holds a zero in it is named in a line under the table.
 * `group`: the column belongs to a named column group (Roll-forward: income). A table with a group gets a header row
 * naming it and a rule on each side of it. `when`: the rows the column applies to; other rows show a dash there
 * and no edit control. */
type ColSpec = {
  key: string; header: string; fmt: Fmt; numeric?: boolean; className?: string; fmtRow?: (v: unknown, r: Row) => ReactNode
  optional?: boolean | 'flag' | 'nonzero'; group?: string; when?: (r: Row) => boolean
}
const has = (v: unknown) => v != null && v !== ''
const filled = (c: ColSpec, v: unknown) => (c.optional === 'flag' ? v === true : c.optional === 'nonzero' ? has(v) && v !== 0 : has(v))

function RowTable({ ex, base, title, cols, onOpen, rowName, reverse, only, note }: {
  ex: Extraction; base: string; title: string; cols: ColSpec[]; onOpen: Open; rowName: (r: Row) => string; reverse?: boolean; only?: Only; note?: ReactNode
}) {
  const { states } = useEdits()
  const list = getPointer(ex.deal, base)
  if (!Array.isArray(list) || list.length === 0) return <p className="rv-muted">No {title.toLowerCase()} in this extraction.</p>
  let rows: Row[] = list.map((r, i) => ({ ...(r as Record<string, unknown>), __i: i }))
  if (reverse) rows = rows.reverse()
  // An edited cell keeps its column even when the extraction itself read nothing there.
  const shown = cols.filter(c => !c.optional || rows.some(r => filled(c, r[c.key]) || states.has(`${base}/${r.__i}/${c.key}`)))
  // Columns left out although a row holds a zero in them: named under the table, so nothing disappears silently.
  const hidden = cols.filter(c => c.optional === 'nonzero' && !shown.includes(c) && rows.some(r => has(r[c.key])))
  if (only) {
    const keep = new Set<number>()
    for (const p of only) if (p.startsWith(base + '/')) keep.add(Number(p.slice(base.length + 1).split('/')[0]))
    rows = rows.filter(r => keep.has(r.__i))
    if (rows.length === 0) return null
  }
  const columns: Column<Row>[] = [
    ...shown.map(c => ({ key: c.key, header: c.header, numeric: c.numeric, render: (r: Row) => {
      const fmt: Fmt = c.fmtRow ? v => c.fmtRow!(v, r) : c.fmt
      if (c.when && !c.when(r)) return <span className="rv-muted">—</span>
      return c.numeric
        ? <EditableValue ex={ex} pointer={`${base}/${r.__i}/${c.key}`} label={`${title}, ${rowName(r)}, ${c.header}`} fmt={fmt} />
        : <span className={c.className}>{fmt(r[c.key])}</span>
    } })),
    { key: '__src', header: 'Source', align: 'right' as const, render: (r: Row) => <SourceRef ex={ex} pointer={`${base}/${r.__i}`} label={`${title}, ${rowName(r)}`} onOpen={onOpen} /> },
    { key: '__c', header: 'Comments', align: 'right' as const, render: (r: Row) => <CommentButton anchor={{ pointer: `${base}/${r.__i}` }} label={`${title}, ${rowName(r)}`} rows compact /> },
  ]
  // A table with a column group is written out here, because DataTable has one header row. Same classes, same cells.
  const groups = shown.map(c => c.group)
  const grouped = groups.some(Boolean)
  // A rule before the first column of a group and before the first column after it.
  const edge = (n: number) => n > 0 && groups[n] !== groups[n - 1]
  const cls = (c: Column<Row>, n: number) => [c.numeric || c.align === 'right' ? 'ds-num' : '', edge(n) ? 'rv-colgroup__edge' : ''].filter(Boolean).join(' ') || undefined
  const spans: { group?: string; span: number; at: number }[] = []
  columns.forEach((_, n) => {
    const last = spans[spans.length - 1]
    if (last && last.group === groups[n]) last.span++; else spans.push({ group: groups[n], span: 1, at: n })
  })
  return (
    <>
      {grouped ? (
        <div className="rv-scroll">
          <table className="ds-table ds-table--compact rv-grouped">
            <caption className="ds-visually-hidden">{title}</caption>
            <thead>
              <tr className="rv-colgroup">
                {spans.map(s => s.group
                  ? <th key={s.at} scope="colgroup" colSpan={s.span} className="rv-colgroup__name rv-colgroup__edge" data-testid="column-group">{s.group}</th>
                  : <td key={s.at} colSpan={s.span} className={edge(s.at) ? 'rv-colgroup__edge' : undefined} />)}
              </tr>
              <tr>{columns.map((c, n) => <th key={c.key} scope="col" className={cls(c, n)}>{c.header}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => <tr key={r.__i} className="ds-row">{columns.map((c, n) => <td key={c.key} className={cls(c, n)}>{c.render!(r, i)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      ) : <div className="rv-scroll"><DataTable<Row> caption={title} captionHidden columns={columns} rows={rows} rowKey={r => String(r.__i)} density="compact" /></div>}
      {note}
      {hidden.length > 0 && <p className="rv-hint rv-tablenote" data-testid="hidden-columns">Not shown, no values in any month: {hidden.map(c => c.header).join(', ')}</p>}
    </>
  )
}

const period: Fmt = v => (typeof v === 'string' ? formatPeriod(v) : text(v))
/** Leverage and interest coverage: a multiple, "8.91x". */
const times: Fmt = v => (typeof v === 'number' ? `${ratio(v)}x` : ratio(v))
/** A loss row is named by whichever period its layout prints: a vintage, an annual period or a semi-annual period number. */
const lossRowName = (r: Row) => (has(r.period) ? String(r.period) : has(r.annual_period) ? String(r.annual_period)
  : has(r.semi_annual_period) ? `semi-annual period ${r.semi_annual_period}` : `row ${r.__i + 1}`)

export const SECTIONS = [
  { id: 'balances', label: 'Balances' },
  { id: 'history', label: 'Trend' },
  { id: 'contracts', label: 'Contracts' },
  { id: 'aging', label: 'Aging' },
  { id: 'losses', label: 'Losses' },
  { id: 'covenants', label: 'Covenants' },
  { id: 'ratios', label: 'Ratios' },
] as const
type SectionId = (typeof SECTIONS)[number]['id']

/** Where each section's values live in the deal object: a filter hides a section none of its pointers reach. */
const SECTION_ROOTS: Record<SectionId, string[]> = {
  balances: ['/tranche_balance', '/prior_closing_tranche_balance', '/tranche_amount', '/program', '/warehouse', '/total_enhancement'],
  history: ['/period_history'],
  contracts: ['/contracts', '/prior_closing_contracts'],
  aging: ['/aging_history'],
  losses: ['/cnl_by_period'],
  covenants: ['/covenants'],
  ratios: ['/financial_ratios', '/ratio_history'],
}
const under = (ptr: string, root: string) => ptr === root || ptr.startsWith(root + '/')

/** A month carries the income split when it holds a value for any of the three wave F keys. */
const SPLIT_KEYS = ['interest_collections', 'prepayment_penalties', 'other_interest'] as const
const hasSplit = (r: Record<string, unknown>) => SPLIT_KEYS.some(k => r[k] != null)

export const OPENING_IS_PRIOR_CLOSING = 'Opening equals the prior month’s closing'

/** The extracted deal object as sections that follow the SetRep pages, with a source link on every value or row.
 * Shows what the extraction holds; computes nothing. `only` (Correct a value) keeps the values a search matched. */
export const ExtractedValues = memo(function ExtractedValues({ ex, onOpen, only }: { ex: Extraction; onOpen: Open; only?: Only }) {
  const [pick, setPick] = useState<SectionId | 'all'>('all')
  const { mode, states } = useEdits()
  const edited = states.size
  // The deal's own names where the API returned them; the built-in names while it loads or if it failed.
  const L = labelsFor(ex, useDealLabels())
  const pages = (getPointer(ex.deal, '/source_pages') ?? {}) as Record<string, number | null>
  const pg = (k: string) => (pages[k] ? `page ${pages[k]}` : undefined)
  const matched = (id: SectionId) => !only || [...only].some(p => SECTION_ROOTS[id].some(r => under(p, r)))
  const show = (id: SectionId) => (pick === 'all' || pick === id) && matched(id)

  // Contracts holds counts only. "Prior closing contracts" is listed when it differs from Opening (the difference
  // rule R11 exists to catch) or carries an edit; when the two are equal one line says so. Display only.
  const opening = shownValue(ex, states, '/contracts/opening')
  const prior = shownValue(ex, states, '/prior_closing_contracts')
  const priorSame = typeof prior === 'number' && typeof opening === 'number' && prior === opening && !states.has('/prior_closing_contracts')

  // Roll-forward income group (tester decision 2). Which columns show depends on which months carry the split.
  // The values are the extraction's own; nothing is added up or checked here.
  const R = L.rollforward
  const months = getPointer(ex.deal, '/period_history')
  const monthRows = (Array.isArray(months) ? months : []) as Record<string, unknown>[]
  const anySplit = monthRows.some(hasSplit)
  const allSplit = monthRows.every(hasSplit)
  const inc = { fmt: money, numeric: true, group: R.income_group }
  const income: ColSpec[] = !anySplit
    ? [{ ...inc, key: 'interest', header: R.interest }]
    : [
      { ...inc, key: 'interest_collections', header: R.interest_collections },
      { ...inc, key: 'prepayment_penalties', header: R.prepayment_penalties },
      { ...inc, key: 'other_interest', header: R.other_interest, optional: 'nonzero' },
      ...(allSplit ? [] : [{ ...inc, key: 'interest', header: R.interest_earlier, when: (r: Row) => !hasSplit(r) }]),
    ]
  const incomeNote = anySplit && !allSplit && !only
    ? <p className="rv-hint rv-tablenote" data-testid="income-note">{R.interest_earlier_note}</p> : null

  const body: Record<SectionId, { title: string; sub?: string; node: ReactNode }> = {
    balances: {
      title: 'Balances', sub: pg('tranche_balance'),
      node: <Kv ex={ex} onOpen={onOpen} only={only} items={[
        { group: L.balances.tranche_balance },
        { label: L.balances.opening, ptr: '/tranche_balance/opening', fmt: money },
        { label: L.balances.prior_closing_balance, ptr: '/prior_closing_tranche_balance', fmt: money },
        { label: L.balances.principal, ptr: '/tranche_balance/principal', fmt: money },
        { label: L.balances.principal_prepayments, ptr: '/tranche_balance/principal_prepayments', fmt: money },
        { label: L.balances.losses, ptr: '/tranche_balance/losses', fmt: money },
        { label: L.balances.recoveries, ptr: '/tranche_balance/recoveries', fmt: money },
        { label: L.balances.interest, ptr: '/tranche_balance/interest', fmt: money },
        { label: L.balances.interest_collections, ptr: '/tranche_balance/interest_collections', fmt: money, part: L.balances.of_which },
        { label: L.balances.prepayment_penalties, ptr: '/tranche_balance/prepayment_penalties', fmt: money, part: L.balances.of_which },
        { label: L.balances.other_interest, ptr: '/tranche_balance/other_interest', fmt: money, part: L.balances.of_which },
        { label: L.balances.closing, ptr: '/tranche_balance/closing', fmt: money },
        { label: L.balances.change_abs, ptr: '/tranche_balance/change_abs', fmt: money },
        { label: L.balances.change_pct, ptr: '/tranche_balance/change_pct', fmt: pct },
        { group: L.balances.tranche_amount },
        { label: L.balances.opening, ptr: '/tranche_amount/opening', fmt: money },
        { label: L.balances.closing, ptr: '/tranche_amount/closing', fmt: money },
        { group: L.balances.facility },
        { label: L.balances.program_limit, ptr: '/program/program_limit', fmt: money },
        { label: L.balances.maximum_program_limit, ptr: '/program/maximum_program_limit', fmt: money },
        { label: L.balances.program_amount, ptr: '/program/program_amount', fmt: money },
        { label: L.balances.unused_facility, ptr: '/program/unused_facility', fmt: money },
        { label: L.balances.program_utilization_pct, ptr: '/program/program_utilization_pct', fmt: pct },
        { group: L.balances.warehouse },
        { label: L.balances.maximum_warehouse_facility_limit, ptr: '/warehouse/maximum_warehouse_facility_limit', fmt: money },
        { label: L.balances.opening_advances_outstanding, ptr: '/warehouse/opening_advances_outstanding', fmt: money },
        { label: L.balances.closing_advances_outstanding, ptr: '/warehouse/closing_advances_outstanding', fmt: money },
        { group: L.balances.enhancement },
        { label: L.balances.total_enhancement_amount, ptr: '/total_enhancement/total_enhancement_amount', fmt: money },
        { label: L.balances.total_enhancement_pct, ptr: '/total_enhancement/total_enhancement_pct', fmt: pct },
      ]} />,
    },
    history: {
      title: 'Roll-forward by month', sub: 'Earlier months come from the last publication when this upload does not print them',
      node: <RowTable ex={ex} onOpen={onOpen} only={only} base="/period_history" title="Roll-forward by month" rowName={r => period(r.period) as string} reverse note={incomeNote} cols={[
        { key: 'period', header: L.rollforward.period, fmt: period },
        { key: 'opening_balance', header: L.rollforward.opening_balance, fmt: money, numeric: true },
        { key: 'principal', header: L.rollforward.principal, fmt: money, numeric: true },
        { key: 'principal_prepayments', header: L.rollforward.principal_prepayments, fmt: money, numeric: true },
        { key: 'new_funded', header: L.rollforward.new_funded, fmt: money, numeric: true, optional: 'nonzero' },
        { key: 'losses', header: L.rollforward.losses, fmt: money, numeric: true },
        { key: 'charge_off', header: L.rollforward.charge_off, fmt: money, numeric: true, optional: 'nonzero' },
        { key: 'ineligible_buyback', header: L.rollforward.ineligible_buyback, fmt: money, numeric: true, optional: 'nonzero' },
        { key: 'adjustment_increase', header: L.rollforward.adjustment_increase, fmt: money, numeric: true, optional: 'nonzero' },
        { key: 'balance_adjustment', header: L.rollforward.balance_adjustment, fmt: money, numeric: true, optional: 'nonzero' },
        { key: 'closing_balance', header: L.rollforward.closing_balance, fmt: money, numeric: true },
        { key: 'closing_contracts', header: L.rollforward.closing_contracts, fmt: count, numeric: true },
        ...income,
      ]} />,
    },
    contracts: {
      title: 'Contracts', sub: pg('outstanding_contracts'),
      node: (
        <>
          <Kv ex={ex} onOpen={onOpen} only={only} items={[
            { label: L.contracts.opening, ptr: '/contracts/opening', fmt: count },
            { label: L.contracts.closing, ptr: '/contracts/closing', fmt: count },
            { label: L.contracts.change_abs, ptr: '/contracts/change_abs', fmt: count },
            { label: L.contracts.change_pct, ptr: '/contracts/change_pct', fmt: pct },
            ...(priorSame ? [] : [{ label: L.contracts.prior_closing_contracts, ptr: '/prior_closing_contracts', fmt: count }]),
          ]} />
          {priorSame && !only && <p className="rv-hint rv-tablenote" data-testid="opening-is-prior">{OPENING_IS_PRIOR_CLOSING}</p>}
        </>
      ),
    },
    aging: {
      title: 'Aging', sub: pg('aging_summary'),
      node: <RowTable ex={ex} onOpen={onOpen} only={only} base="/aging_history" title="Aging" rowName={r => period(r.period) as string} cols={[
        { key: 'period', header: L.aging.period, fmt: period },
        { key: 'current_0_30', header: L.aging.current_0_30, fmt: money, numeric: true },
        { key: 'days_31_60', header: L.aging.days_31_60, fmt: money, numeric: true },
        { key: 'days_61_90', header: L.aging.days_61_90, fmt: money, numeric: true },
        { key: 'payment_deferral', header: L.aging.payment_deferral, fmt: money, numeric: true, optional: true },
        { key: 'written_off', header: L.aging.written_off, fmt: money, numeric: true },
        { key: 'closing_balance', header: L.aging.closing_balance, fmt: money, numeric: true },
        { key: 'cumulative_net_losses', header: L.aging.cumulative_net_losses, fmt: money, numeric: true },
        { key: 'reconciles', header: L.aging.reconciles, fmt: yesNo },
      ]} />,
    },
    losses: {
      title: 'Cumulative net losses by vintage', sub: pg('cumulative_losses'),
      // One catalogue for every layout: F-PIL vintages (gross losses, recoveries), MOVE Trust vintages, Finloc's
      // semi-annual periods, TLFC's half-years, Meridian's and TPine's annual periods. Only the keys a report carries show.
      node: <RowTable ex={ex} onOpen={onOpen} only={only} base="/cnl_by_period" title="Cumulative net losses by vintage" rowName={lossRowName} cols={[
        { key: 'period', header: L.losses.period, fmt: text, optional: true },
        { key: 'annual_period', header: L.losses.annual_period, fmt: text, optional: true },
        { key: 'semi_annual_period', header: L.losses.semi_annual_period, fmt: text, optional: true },
        { key: 'advance_range', header: L.losses.advance_range, fmt: text, optional: true },
        { key: 'tranches', header: L.losses.tranches, fmt: text, optional: true },
        { key: 'tranches_originated', header: L.losses.tranches_originated, fmt: text, optional: true },
        { key: 'original_finance_contract_npv', header: L.losses.original_finance_contract_npv, fmt: money, numeric: true, optional: true },
        { key: 'original_finance_contract_nbv', header: L.losses.original_finance_contract_nbv, fmt: money, numeric: true, optional: true },
        { key: 'tranche_balance_funded', header: L.losses.tranche_balance_funded, fmt: money, numeric: true, optional: true },
        { key: 'period_original_balance', header: L.losses.period_original_balance, fmt: money, numeric: true, optional: true },
        { key: 'gross_losses', header: L.losses.gross_losses, fmt: money, numeric: true, optional: true },
        { key: 'actual_recoveries', header: L.losses.actual_recoveries, fmt: money, numeric: true, optional: true },
        { key: 'estimated_recoveries', header: L.losses.estimated_recoveries, fmt: money, numeric: true, optional: true },
        { key: 'current_period_losses', header: L.losses.current_period_losses, fmt: money, numeric: true, optional: true },
        { key: 'losses_allocated', header: L.losses.losses_allocated, fmt: money, numeric: true, optional: true },
        { key: 'period_cumulative_net_losses', header: L.losses.period_cumulative_net_losses, fmt: money, numeric: true, optional: true },
        { key: 'cumulative_net_losses', header: L.losses.cumulative_net_losses, fmt: money, numeric: true, optional: true },
        { key: 'cnl_ratio_pct', header: L.losses.cnl_ratio_pct, fmt: pct, numeric: true },
        { key: 'cnl_ratio_reported_pct', header: L.losses.cnl_ratio_reported_pct, fmt: pct, numeric: true, optional: true },
        { key: 'cnl_limit', header: L.losses.cnl_limit, fmt: pct, numeric: true, optional: true },
        { key: 'event_of_default_trigger_pct', header: L.losses.event_of_default_trigger_pct, fmt: pct, numeric: true, optional: true },
        { key: 'spread_pct', header: L.losses.spread_pct, fmt: pct, numeric: true, optional: true },
        { key: 'cnl_within_limit', header: L.losses.cnl_within_limit, fmt: yesNo, optional: true },
        { key: 'cnl_limit_is_exception', header: L.losses.cnl_limit_is_exception, fmt: yesNo, optional: 'flag' },
      ]} />,
    },
    covenants: {
      title: 'Covenants', sub: pg('quantitative_tests'),
      node: <CovenantTable ex={ex} onOpen={onOpen} only={only} />,
    },
    ratios: {
      title: 'Financial ratios', sub: pg('financial_ratios'),
      node: (
        <>
          <RowTable ex={ex} onOpen={onOpen} only={only} base="/financial_ratios" title="Financial ratios" rowName={r => text(r.label) as string} cols={[
            { key: 'group', header: L.ratios.group, fmt: text },
            { key: 'label', header: L.ratios.label, fmt: text },
            { key: 'value', header: L.ratios.value, fmt: text, numeric: true, fmtRow: (v, r) => byFormat(v, r.format) },
            { key: 'vintage', header: L.ratios.vintage, fmt: text },
          ]} />
          <div className="rv-gap" />
          <RowTable ex={ex} onOpen={onOpen} only={only} base="/ratio_history" title="Ratio history" rowName={r => text(r.month) as string} reverse cols={[
            { key: 'month', header: L.ratio_history.month, fmt: text },
            { key: 'delinquency_ratio_pct', header: L.ratio_history.delinquency_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'monthly_delinquency_ratio_pct', header: L.ratio_history.monthly_delinquency_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'rolling_3month_loss_ratio_pct', header: L.ratio_history.rolling_3month_loss_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'rolling_12month_loss_ratio_pct', header: L.ratio_history.rolling_12month_loss_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'loss_ratio_pct', header: L.ratio_history.loss_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'rvl_ratio_pct', header: L.ratio_history.rvl_ratio_pct, fmt: pct, numeric: true, optional: true },
            { key: 'interest_coverage_ratio', header: L.ratio_history.interest_coverage_ratio, fmt: times, numeric: true, optional: true },
            { key: 'debt_equity_ratio', header: L.ratio_history.debt_equity_ratio, fmt: times, numeric: true, optional: true },
            { key: 'total_equity', header: L.ratio_history.total_equity, fmt: money, numeric: true, optional: true },
          ]} />
        </>
      ),
    },
  }

  return (
    <Card title="Extracted values" subtitle={<>What the extraction read, by SetRep section. Every value links to its page.
      {mode === 'edit' && ' TAO Admin can edit a value; the original stays on record.'}
      {mode === 'correct' && ' Correct… changes a published value as a new version.'}
      {mode === 'read' && edited > 0 && ' Read only. Only a TAO Admin can edit a value.'}
      {edited > 0 && <b data-testid="edited-summary"> {edited} value{edited === 1 ? '' : 's'} edited.</b>}</>}
      actions={
        <div className="rv-sections" role="group" aria-label="Show section">
          <button type="button" className="rv-chip" aria-pressed={pick === 'all'} onClick={() => setPick('all')}>All</button>
          {SECTIONS.map(s => <button key={s.id} type="button" className="rv-chip" aria-pressed={pick === s.id} onClick={() => setPick(s.id)}>{s.label}</button>)}
        </div>
      }>
      {SECTIONS.filter(s => show(s.id)).map(s => (
        <Fragment key={s.id}>
          <section aria-labelledby={`rv-sec-${s.id}`} className="rv-section" >
            <h3 id={`rv-sec-${s.id}`} className="rv-section__title">{body[s.id].title}{body[s.id].sub && <span className="rv-muted"> · {body[s.id].sub}</span>}</h3>
            {body[s.id].node}
          </section>
        </Fragment>
      ))}
      {only && SECTIONS.every(s => !show(s.id)) && <p className="rv-muted" data-testid="no-match">No value in {pick === 'all' ? 'the report' : 'this section'} matches the search.</p>}
    </Card>
  )
})

/** The covenant tests. Facility utilization is not a covenant column: it is under Balances, Facility. */
function CovenantTable({ ex, onOpen, only }: { ex: Extraction; onOpen: Open; only?: Only }) {
  const names = useDealLabels()
  const L = labelsFor(ex, names).covenants
  // The name of a value in its Edit / Correct control: the deal's name once loaded, else the words used before.
  const valueName = dealName(names, 'covenants.current_value') ?? 'value'
  const thresholdName = dealName(names, 'covenants.threshold') ?? 'threshold'
  const list = getPointer(ex.deal, '/covenants')
  if (!Array.isArray(list) || list.length === 0) return <p className="rv-muted">No covenants in this extraction.</p>
  type C = Record<string, unknown> & { __i: number }
  let rows: C[] = list.map((c, i) => ({ ...(c as Record<string, unknown>), __i: i }))
  if (only) rows = rows.filter(c => [...only].some(p => under(p, `/covenants/${c.__i}`)))
  if (only && rows.length === 0) return null
  const cell = (c: C, key: string, header: string, fmt: Fmt) =>
    <EditableValue ex={ex} pointer={`/covenants/${c.__i}/${key}`} label={`Covenant ${text(c.legal_ref)}, ${header}`} fmt={fmt} />
  const columns: Column<C>[] = [
    { key: 'legal_ref', header: L.legal_ref, render: c => text(c.legal_ref), emphasis: true },
    { key: 'description', header: L.description, render: c => <span className="rv-desc">{text(c.description)}</span> },
    { key: 'kind', header: L.kind, render: c => text(c.kind) },
    { key: 'current_value', header: L.current_value, numeric: true, render: c => cell(c, 'current_value', valueName, v => covenantValue(v, c.threshold)) },
    { key: 'threshold', header: L.threshold, numeric: true, render: c => cell(c, 'threshold', thresholdName, v => covenantValue(v, c.threshold)) },
    { key: 'status', header: L.status, render: c => (c.status ? <CovenantPill status={String(c.status)} size="sm" /> : '—') },
    { key: 'reported_triggered', header: L.reported_triggered, render: c => text(c.reported_triggered) },
    { key: '__src', header: 'Source', align: 'right', render: c => <SourceRef ex={ex} pointer={`/covenants/${c.__i}`} label={`Covenant ${text(c.legal_ref)}`} onOpen={onOpen} /> },
    { key: '__c', header: 'Comments', align: 'right', render: c => <CommentButton anchor={{ pointer: `/covenants/${c.__i}` }} label={`Covenant ${text(c.legal_ref)}`} rows compact /> },
  ]
  return <div className="rv-scroll"><DataTable<C> caption="Covenants" captionHidden columns={columns} rows={rows} rowKey={c => String(c.__i)} density="compact" /></div>
}
