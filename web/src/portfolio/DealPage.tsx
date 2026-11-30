import { Fragment, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CovenantPill, DataTable, KpiRow, KpiTile, StatusPill, formatPeriod, type Column, Button } from '@/design/components'
import { usePageHeader } from '@/shell/header'
import { AdminStrip } from './AdminStrip'
import { CorrectionsTable } from './Corrections'
import { CovenantTable } from './Covenants'
import { paths, usePublished } from './data'
import { cnlBaseKey, cnlLossKey, cnlVintage, commonDealNamePrefix, dealPeriod, ratioKind, shortName, terms } from './fmt'
import { links, usePortfolioParams, useShell } from './nav'
import { Num } from './Num'
import { nameFor, type Labels } from './labels'
import { kpiDelta } from './polarity'
import { PeriodPicker } from './ProgramSummary'
import { RatioChart } from './RatioChart'
import { Top10Panel } from './Top10'
import { AsOfPill, LoadGate, behindOf, crumbs, dealMonth, programName } from './shared'
import type { AgingRow, CnlRow, Deal, FinancialRatio, IncomeSplit, PeriodRow, ProgramAggregate } from './types'
import { OlderVersionBanner, VersionStatus } from './Versions'

/** Deal page: Deal Metrics, covenants with legal reference, ratio history, prev / next deal, period picker. */
export function DealPage() {
  const shell = useShell()
  const L = links(shell)
  const nav = useNavigate()
  const { programId, dealId, period, version } = usePortfolioParams()
  const load = usePublished<Deal>(programId && dealId ? paths.deal(programId, dealId, period, version) : null)
  const deal = load.state === 'ok' ? load.data : undefined
  // The program gives prev / next within it. At the deal's newest publication: the program's latest month, so each
  // neighbour opens at its own newest month. At an older month: the program as of that month.
  const shown = deal ? dealPeriod(deal) : undefined
  const progPeriod = deal && shown && deal.available_periods?.length && shown !== deal.available_periods[0] ? shown : undefined
  const prog = usePublished<ProgramAggregate>(programId && deal ? paths.program(programId, progPeriod) : null)
  const siblings = prog.state === 'ok' ? [...prog.data.deals].sort((a, b) => a.deal_name.localeCompare(b.deal_name)) : []
  const prefix = commonDealNamePrefix(siblings.map(d => d.deal_name))
  const i = siblings.findIndex(d => d.deal_slug === dealId)
  const prev = i > 0 ? siblings[i - 1] : undefined
  const next = i >= 0 && i < siblings.length - 1 ? siblings[i + 1] : undefined
  // This deal is behind the program month (its newer report is not published yet).
  const behind = prog.state === 'ok' && dealId ? behindOf(prog.data, dealId) : undefined
  const behindHere = behind && behind.as_of === shown ? behind : undefined
  const pname = prog.state === 'ok' ? programName(prog.data) : programId ?? ''
  // A version link keeps the month on screen; the current version has no ?version (program links never carry one).
  const versionHref = (v: number | undefined) => programId && dealId ? L.deal(programId, dealId, shown, v) : L.portfolio()
  usePageHeader({
    title: deal ? deal.deal_name : 'Deal',
    status: deal ? <><CovenantPill status={deal.worst_status} />{behindHere && prog.state === 'ok' && <AsOfPill p={prog.data} dealSlug={behindHere.deal_slug} />}<VersionStatus d={deal} hrefFor={versionHref} /></> : undefined,
    subtitle: deal ? <>Collection period {deal.collection_period}{deal.settlement_date ? ` · settled ${deal.settlement_date}` : ''}{deal.prior_period ? ` · compared with ${formatPeriod(deal.prior_period)}` : ''}</> : undefined,
    crumbs: crumbs(shell, L.portfolio(), { label: pname, href: programId ? L.program(programId) : undefined }, { label: deal ? shortName(deal.deal_name, prefix) : dealId ?? '' }),
    actions: programId ? <>
      {prev && <Button as="link" to={L.deal(programId, prev.deal_slug, prog.state === 'ok' ? dealMonth(prog.data, prev.deal_slug) : undefined)} aria-label={`Previous deal: ${prev.deal_name}`} size="sm">‹ {shortName(prev.deal_name, prefix)}</Button>}
      {next && <Button as="link" to={L.deal(programId, next.deal_slug, prog.state === 'ok' ? dealMonth(prog.data, next.deal_slug) : undefined)} aria-label={`Next deal: ${next.deal_name}`} size="sm">{shortName(next.deal_name, prefix)} ›</Button>}
    </> : undefined,
  })
  return (
    <LoadGate load={load}>{d => (
      <div className="pf-stack">
        {shell === 'admin' && <AdminStrip deal={d} />}
        <OlderVersionBanner d={d} currentHref={versionHref(undefined)} />
        {behindHere && prog.state === 'ok' && (
          <p className="pf-behind" role="note">{shortName(d.deal_name, prefix)} is as of {formatPeriod(behindHere.as_of)}; its {formatPeriod(prog.data.period)} report is not published yet.</p>
        )}
        <div className="pf-toolbar">
          <PeriodPicker periods={d.available_periods} value={dealPeriod(d)} onChange={per => programId && dealId && nav(L.deal(programId, dealId, per))} />
        </div>
        <DealView d={d} />
      </div>
    )}</LoadGate>
  )
}

/** Everything on the deal page that shows a number. Pure: the reference test renders it with each dashboard.json. */
export function DealView({ d }: { d: Deal }) {
  const t = terms(d.terminology ?? undefined)
  const tb = d.tranche_balance, ct = d.contracts, pg = d.program, wh = d.warehouse
  const cur = dealPeriod(d)
  const agingIdx = Math.max(0, d.aging_history.findIndex(a => a.period === cur))
  const aging = d.aging_history[agingIdx] as AgingRow | undefined
  const chargeOff = tb.charge_off !== null && tb.charge_off !== undefined
  // Row and column names: the deal's label where it has a layout name or its own, else the wording here (labels.ts).
  const lb = d.labels
  const n = (element: string, own: string) => nameFor(lb, element, own)
  return (
    <>
      <section aria-labelledby="pf-dm" className="pf-stack">
        <h2 id="pf-dm" className="pf-section">Deal Metrics</h2>
        <KpiRow>
          <KpiTile label={t.balance} value={<Num v={tb.closing} kind="money" field="tranche_balance.closing" />}
            delta={{ ...kpiDelta('tranche_balance', tb.change_abs), label: 'Change vs last period', value: <><Num v={tb.change_abs} kind="signed-money" field="tranche_balance.change_abs" /> (<Num v={tb.change_pct} kind="pct" field="tranche_balance.change_pct" />)</> }} context="vs last period" />
          <KpiTile label="Outstanding contracts" value={<Num v={ct.closing} kind="count" field="contracts.closing" />}
            delta={{ ...kpiDelta('contracts', ct.change_abs), label: 'Change vs last period', value: <><Num v={ct.change_abs} kind="signed-count" field="contracts.change_abs" />{ct.change_pct !== null && <> (<Num v={ct.change_pct} kind="pct" field="contracts.change_pct" />)</>}</> }} context="vs last period" />
          {pg && <KpiTile label="Facility utilization" value={<Num v={pg.program_utilization_pct} kind="pct" field="program.program_utilization_pct" />}
            context={<><Num v={pg.program_amount} kind="money" field="program.program_amount" /> of <Num v={pg.program_limit} kind="money" field="program.program_limit" /></>} />}
          {d.total_enhancement && <KpiTile label="Total enhancement" value={<Num v={d.total_enhancement.total_enhancement_amount} kind="money" field="total_enhancement.total_enhancement_amount" />}
            context={<><Num v={d.total_enhancement.total_enhancement_pct} kind="pct" field="total_enhancement.total_enhancement_pct" /> of balance</>} />}
          <KpiTile label="Covenant tests" tone={d.covenant_summary.BREACH ? 'bad' : d.covenant_summary.WATCH ? 'warn' : 'ok'}
            value={<><Num v={d.covenant_summary.BREACH} kind="count" field="covenant_summary.BREACH" /> <span className="pf-kpiword">breach</span> · <Num v={d.covenant_summary.WATCH} kind="count" field="covenant_summary.WATCH" /> <span className="pf-kpiword">watch</span></>}
            context={<><Num v={d.covenant_summary.OK} kind="count" field="covenant_summary.OK" /> OK · <Num v={d.covenant_summary.AVAILABLE} kind="count" field="covenant_summary.AVAILABLE" /> available</>} />
        </KpiRow>

        <div className="pf-grid2">
          <Card title="Balances" subtitle={`${t.balance} roll-forward this period`}>
            <dl className="pf-dl pf-dl--num">
              <dt>{n('tranche_balance.opening', `Opening ${t.balance.toLowerCase()}`)}</dt><dd><Num v={tb.opening} kind="money" field="tranche_balance.opening" /></dd>
              <dt>{n('tranche_balance.principal', 'Principal')}</dt><dd><Num v={tb.principal} kind="money" field="tranche_balance.principal" /></dd>
              <dt>{n('tranche_balance.principal_prepayments', 'Prepayments')}</dt><dd><Num v={tb.principal_prepayments} kind="money" field="tranche_balance.principal_prepayments" /></dd>
              <dt>{n('tranche_balance.losses', 'Losses')}</dt><dd><Num v={tb.losses} kind="money" field="tranche_balance.losses" /></dd>
              {chargeOff && <><dt>{n('tranche_balance.charge_off', 'Charge-off')}</dt><dd><Num v={tb.charge_off} kind="money" field="tranche_balance.charge_off" /></dd></>}
              <dt className="pf-strong">{n('tranche_balance.closing', `Closing ${t.balance.toLowerCase()}`)}</dt><dd className="pf-strong"><Num v={tb.closing} kind="money" field="tranche_balance.closing" /></dd>
              <dt>{n('tranche_balance.interest', 'Interest collected')}</dt><dd><Num v={tb.interest} kind="money" field="tranche_balance.interest" /></dd>
              {incomeParts(tb).map(p => (
                <Fragment key={p.key}>
                  <dt className="pf-part">{n(`tranche_balance.${p.key}`, p.label)}</dt><dd className="pf-part"><Num v={tb[p.key]} kind="money" field={`tranche_balance.${p.key}`} /></dd>
                </Fragment>
              ))}
              <dt>{n('tranche_balance.recoveries', 'Recoveries')}</dt><dd><Num v={tb.recoveries} kind="money" field="tranche_balance.recoveries" /></dd>
              {d.tranche_amount && <><dt>{t.amount} (closing)</dt><dd><Num v={d.tranche_amount.closing} kind="money" field="tranche_amount.closing" /></dd></>}
            </dl>
          </Card>
          <Card title="Facility and contracts">
            <dl className="pf-dl pf-dl--num">
              <dt>{n('contracts.opening', 'Opening contracts')}</dt><dd><Num v={ct.opening} kind="count" field="contracts.opening" /></dd>
              <dt>{n('contracts.closing', 'Closing contracts')}</dt><dd><Num v={ct.closing} kind="count" field="contracts.closing" /></dd>
              {pg && <>
                <dt>{n('program.program_limit', 'Facility limit')}</dt><dd><Num v={pg.program_limit} kind="money" field="program.program_limit" /></dd>
                <dt>{n('program.program_amount', 'Drawn')}</dt><dd><Num v={pg.program_amount} kind="money" field="program.program_amount" /></dd>
                {pg.unused_facility !== null && <><dt>{n('program.unused_facility', 'Unused facility')}</dt><dd><Num v={pg.unused_facility} kind="money" field="program.unused_facility" /></dd></>}
                {pg.maximum_program_limit !== null && <><dt>{n('program.maximum_program_limit', 'Maximum program limit')}</dt><dd><Num v={pg.maximum_program_limit} kind="money" field="program.maximum_program_limit" /></dd></>}
              </>}
              {wh && wh.maximum_warehouse_facility_limit !== null && <>
                <dt>{n('warehouse.maximum_warehouse_facility_limit', 'Warehouse limit')}</dt><dd><Num v={wh.maximum_warehouse_facility_limit} kind="money" field="warehouse.maximum_warehouse_facility_limit" /></dd>
                <dt>{n('warehouse.closing_advances_outstanding', 'Warehouse advances (closing)')}</dt><dd><Num v={wh.closing_advances_outstanding} kind="money" field="warehouse.closing_advances_outstanding" /></dd>
              </>}
            </dl>
          </Card>
        </div>

        <Card title="Balance history" subtitle="Published periods in this report" padding="flush">
          <PeriodTable rows={d.period_history} balanceLabel={t.balance} labels={lb} />
        </Card>

        <Card title="Aging" subtitle={aging ? `Buckets by period · ${aging.written_off_bucket_label} shown as written off` : undefined} padding="flush">
          <AgingTable rows={d.aging_history} current={agingIdx} labels={lb} />
        </Card>

        <Card title="Losses and CNL by vintage" padding="flush"
          subtitle={aging ? <>Losses this period <Num v={tb.losses} kind="money" field="tranche_balance.losses" /> · recoveries <Num v={tb.recoveries} kind="money" field="tranche_balance.recoveries" /> · cumulative net losses <Num v={aging.cumulative_net_losses} kind="money" field={`aging_history.${agingIdx}.cumulative_net_losses`} /></> : undefined}>
          <CnlTable rows={d.cnl_by_period} labels={lb} />
        </Card>

        <Card title="Borrower and portfolio ratios" padding="flush">
          <RatiosTable ratios={d.financial_ratios} labels={lb} />
        </Card>
        <Top10Panel d={d} />
        {d.data_corrections && d.data_corrections.length > 0 && (
          <Card title="Data corrections" subtitle="Values corrected after review, as recorded on the published deal" padding="flush">
            <CorrectionsTable rows={d.data_corrections} labels={lb} />
          </Card>
        )}
      </section>

      <Card title="Covenant tests" subtitle={`Published status at a ${Math.round(d.watch_buffer_pct * 100)}% watch buffer`} padding="flush">
        <CovenantTable covenants={d.covenants} labels={lb} />
      </Card>

      <Card title="Ratio history" subtitle="Latest 13 months, one series at a time">
        <RatioChart history={d.ratio_history} labels={lb} />
      </Card>
    </>
  )
}

const INCOME_PARTS = [
  { key: 'interest_collections', label: 'Interest collections' },
  { key: 'prepayment_penalties', label: 'Prepayment penalties' },
  { key: 'other_interest', label: 'Other interest' },
] as const
type IncomeKey = typeof INCOME_PARTS[number]['key']
/** The record carries the income split (any of the three keys, even as null). Earlier publications carry none. */
const hasSplit = (r: IncomeSplit) => INCOME_PARTS.some(p => r[p.key] !== undefined)
const nonZero = (v: number | null | undefined) => typeof v === 'number' && v !== 0
/** Parts shown under "Interest collected": the two printed on every split report, and other interest when it is not zero. */
const incomeParts = (r: IncomeSplit) => !hasSplit(r) ? [] : INCOME_PARTS.filter(p => p.key !== 'other_interest' || nonZero(r.other_interest))

export const INCOME_GROUP = 'Income (not part of the balance)'
export const EARLIER_NOTE = 'Months published before the split show one Interest figure, which can include prepayment penalties.'

/** Balance history: the roll-forward columns, then the income group. The group is display only; nothing is summed. */
export function PeriodTable({ rows, balanceLabel, labels }: { rows: PeriodRow[]; balanceLabel: string; labels?: Labels }) {
  const n = (field: string, own: string) => nameFor(labels, `period_history.${field}`, own)
  const idx = rows.map((r, i) => ({ r, i })).reverse()
  type R = typeof idx[number]
  type Col = { key: string; header: string; emphasis?: boolean; render: (x: R) => ReactNode }
  const m = (k: keyof PeriodRow, kind: 'money' | 'count' = 'money') => (x: R) => <Num v={x.r[k] as number} kind={kind} field={`period_history.${x.i}.${k}`} />
  const blank = <span className="pf-muted">—</span>
  // A part is shown for rows that carry the split; a row without it has its one figure under "Interest (earlier reports)".
  const part = (k: IncomeKey) => (x: R) => hasSplit(x.r) ? <Num v={x.r[k]} kind="money" field={`period_history.${x.i}.${k}`} /> : blank
  const hasCO = rows.some(r => r.charge_off !== null && r.charge_off !== undefined)
  const balance: Col[] = [
    { key: 'period', header: n('period', 'Period'), emphasis: true, render: x => formatPeriod(x.r.period) },
    { key: 'opening', header: n('opening_balance', 'Opening'), render: m('opening_balance') },
    { key: 'principal', header: n('principal', 'Principal'), render: m('principal') },
    { key: 'prepay', header: n('principal_prepayments', 'Prepayments'), render: m('principal_prepayments') },
    { key: 'losses', header: n('losses', 'Losses'), render: m('losses') },
    ...(hasCO ? [{ key: 'co', header: n('charge_off', 'Charge-off'), render: m('charge_off') }] : []),
    { key: 'closing', header: n('closing_balance', `Closing ${balanceLabel.toLowerCase()}`), render: m('closing_balance') },
    { key: 'contracts', header: n('closing_contracts', 'Contracts'), render: m('closing_contracts', 'count') },
  ]
  const anySplit = rows.some(hasSplit)
  const earlier = anySplit && rows.some(r => !hasSplit(r))
  const income: Col[] = !anySplit
    ? [{ key: 'interest', header: n('interest', 'Interest'), render: m('interest') }]
    : [
      { key: 'ic', header: n('interest_collections', 'Interest collections'), render: part('interest_collections') },
      { key: 'pp', header: n('prepayment_penalties', 'Prepayment penalties'), render: part('prepayment_penalties') },
      ...(rows.some(r => nonZero(r.other_interest)) ? [{ key: 'oi', header: n('other_interest', 'Other interest'), render: part('other_interest') }] : []),
      ...(earlier ? [{ key: 'interest', header: `${n('interest', 'Interest')} (earlier reports)`, render: (x: R) => hasSplit(x.r) ? blank : m('interest')(x) }] : []),
    ]
  const cls = (c: Col, first: boolean, head = false) => [c.key === 'period' ? '' : 'ds-num', c.emphasis && !head ? 'ds-key' : '', first ? 'pf-income-first' : ''].filter(Boolean).join(' ') || undefined
  return (
    <>
      <div className="ds-table-wrap ds-table-wrap--x pf-ptable" role="region" aria-label="Balance history" tabIndex={0}>
        <table className="ds-table ds-table--compact">
          <caption className="ds-visually-hidden">Balance history</caption>
          <thead>
            <tr className="pf-grouphead">
              <td colSpan={balance.length} />
              <th scope="colgroup" colSpan={income.length} className="pf-income-first" id="pf-income-group">{INCOME_GROUP}</th>
            </tr>
            <tr>
              {balance.map(c => <th key={c.key} scope="col" className={cls(c, false, true)}>{c.header}</th>)}
              {income.map((c, n) => <th key={c.key} scope="col" className={cls(c, n === 0, true)} headers="pf-income-group">{c.header}</th>)}
            </tr>
          </thead>
          <tbody>
            {idx.map(x => (
              <tr key={x.r.period} className="ds-row">
                {balance.map(c => <td key={c.key} className={cls(c, false)}>{c.render(x)}</td>)}
                {income.map((c, n) => <td key={c.key} className={cls(c, n === 0)}>{c.render(x)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {earlier && <p className="pf-tablenote" role="note">{EARLIER_NOTE}</p>}
    </>
  )
}

function AgingTable({ rows, current, labels }: { rows: AgingRow[]; current: number; labels?: Labels }) {
  const n = (field: string, own: string) => nameFor(labels, `aging_history.${field}`, own)
  type R = { r: AgingRow; i: number }
  const data: R[] = rows.map((r, i) => ({ r, i }))
  const m = (k: keyof AgingRow) => (x: R) => <Num v={x.r[k] as number} kind="money" field={`aging_history.${x.i}.${k}`} />
  const cols: Column<R>[] = [
    { key: 'period', header: n('period', 'Period'), emphasis: true, render: x => <>{formatPeriod(x.r.period)}{x.i === current && <span className="pf-muted pf-small"> current</span>}</> },
    { key: 'c', header: n('current_0_30', 'Current (0–30)'), numeric: true, render: m('current_0_30') },
    { key: 'd31', header: n('days_31_60', '31–60 days'), numeric: true, render: m('days_31_60') },
    { key: 'd61', header: n('days_61_90', '61–90 days'), numeric: true, render: m('days_61_90') },
    { key: 'wo', header: n('written_off', 'Written off'), numeric: true, render: m('written_off') },
    { key: 'cl', header: n('closing_balance', 'Closing balance'), numeric: true, render: m('closing_balance') },
    { key: 'rec', header: n('reconciles', 'Reconciles'), render: x => x.r.reconciles ? <StatusPill tone="ok" size="sm">Yes</StatusPill> : <StatusPill tone="warn" size="sm">No</StatusPill> },
  ]
  return <DataTable columns={cols} rows={data} rowKey={x => x.r.period} selectedKey={rows[current]?.period ?? null} caption="Aging buckets" captionHidden density="compact" />
}

function CnlTable({ rows, labels }: { rows: CnlRow[]; labels?: Labels }) {
  const n = (field: string | undefined, own: string) => field ? nameFor(labels, `cnl_by_period.${field}`, own) : own
  // Original balance and Cumulative net losses: the name of the field this deal's rows carry (the first row's).
  const first = rows[0] as CnlRow | undefined
  type R = { r: CnlRow; i: number }
  const data: R[] = rows.map((r, i) => ({ r, i }))
  const cols: Column<R>[] = [
    { key: 'v', header: n('period', 'Vintage'), emphasis: true, render: x => <>{cnlVintage(x.r)}{x.r.advance_range ? <span className="pf-muted pf-small"> · advances {x.r.advance_range}</span> : null}</> },
    { key: 'base', header: n(first && cnlBaseKey(first), 'Original balance'), numeric: true, render: x => { const k = cnlBaseKey(x.r); return <Num v={k ? (x.r[k] as number) : null} kind="money" field={k ? `cnl_by_period.${x.i}.${k}` : undefined} /> } },
    { key: 'cnl', header: n(first && cnlLossKey(first), 'Cumulative net losses'), numeric: true, render: x => { const k = cnlLossKey(x.r); return <Num v={k ? (x.r[k] as number) : null} kind="money" field={k ? `cnl_by_period.${x.i}.${k}` : undefined} /> } },
    { key: 'ratio', header: n('cnl_ratio_pct', 'CNL ratio'), numeric: true, render: x => <Num v={x.r.cnl_ratio_pct} kind="pct" field={`cnl_by_period.${x.i}.cnl_ratio_pct`} /> },
    { key: 'limit', header: n('cnl_limit', 'Limit'), numeric: true, render: x => <Num v={x.r.cnl_limit} kind="pct" field={`cnl_by_period.${x.i}.cnl_limit`} /> },
    { key: 'ok', header: n('cnl_within_limit', 'Within limit'), render: x => x.r.cnl_within_limit === null || x.r.cnl_within_limit === undefined
      ? <StatusPill tone="neutral" size="sm">No limit</StatusPill>
      : x.r.cnl_within_limit ? <StatusPill tone="ok" size="sm">Within</StatusPill> : <StatusPill tone="bad" size="sm">Over</StatusPill> },
  ]
  return <DataTable columns={cols} rows={data} rowKey={x => String(x.i)} caption="CNL by vintage" captionHidden density="compact"
    empty={{ title: 'No CNL table in this report' }} />
}

function RatiosTable({ ratios, labels }: { ratios: FinancialRatio[]; labels?: Labels }) {
  const n = (field: string, own: string) => nameFor(labels, `financial_ratios.${field}`, own)
  type R = { r: FinancialRatio; i: number }
  const data: R[] = ratios.map((r, i) => ({ r, i }))
  const cols: Column<R>[] = [
    { key: 'g', header: n('group', 'Group'), render: x => <span className="pf-muted">{x.r.group}</span> },
    { key: 'l', header: n('label', 'Ratio'), emphasis: true, render: x => <>{x.r.label}{x.r.vintage ? <span className="pf-muted pf-small"> · {x.r.vintage}</span> : null}</> },
    { key: 'v', header: n('value', 'Value'), numeric: true, render: x => <Num v={x.r.value} kind={ratioKind(x.r.format)} field={`financial_ratios.${x.i}.value`} /> },
  ]
  return <DataTable columns={cols} rows={data} rowKey={x => x.r.key + x.i} caption="Borrower and portfolio ratios" captionHidden density="compact" />
}
