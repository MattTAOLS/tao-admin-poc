/** Every row and column name of Extracted values, in one place. `labelsFor(ex, effective)` is the only way the panel
 * reads a name. Tester decision 1: `effective` is the deal's own names from GET /master/deals/{deal_slug}/labels
 * (contracts/labels.json holds the keys, `<section>.<name>` as in LABELS). It is the top layer; LAYOUT_LABELS and LABELS
 * stay as the fallback while that request loads, if it fails, and for a key it does not return.
 *
 * LAYOUT_LABELS: where a SetRep layout prints one signed adjustment column, the extraction splits it into a decrease
 * (`charge_off`) and an increase (`adjustment_increase`) for rule R05. Those two columns take the printed column's
 * name for that layout, so a value does not sit under "Charge-off" on a report that prints no charge-off column.
 * The names are the headers the extraction engines quote (worker/extract/engines, worker/extract/templates). */
import type { Extraction } from './types'

export const LABELS = {
  balances: {
    tranche_balance: 'Tranche balance',
    opening: 'Opening',
    prior_closing_balance: 'Prior closing balance',
    principal: 'Principal',
    principal_prepayments: 'Principal prepayments',
    losses: 'Defaults / losses',
    recoveries: 'Recoveries',
    interest: 'Interest',
    // The income columns the report prints (tester decision 2). Not always parts of Interest: F-PIL and the servicer report leave
    // penalties out of it, and some layouts leave other interest out. So the prefix says only that the line is printed.
    of_which: 'as printed:',
    interest_collections: 'Interest collections',
    prepayment_penalties: 'Prepayment penalties',
    other_interest: 'Other interest',
    closing: 'Closing',
    change_abs: 'Change',
    change_pct: 'Change %',
    tranche_amount: 'Tranche amount',
    facility: 'Facility',
    program_limit: 'Facility limit',
    maximum_program_limit: 'Maximum facility limit',
    program_amount: 'Amount outstanding',
    unused_facility: 'Unused facility',
    program_utilization_pct: 'Utilization',
    warehouse: 'Warehouse',
    maximum_warehouse_facility_limit: 'Warehouse limit',
    opening_advances_outstanding: 'Opening advances',
    closing_advances_outstanding: 'Closing advances',
    enhancement: 'Enhancement',
    total_enhancement_amount: 'Total enhancement',
    total_enhancement_pct: 'Total enhancement %',
  },
  rollforward: {
    period: 'Period',
    opening_balance: 'Opening',
    principal: 'Principal',
    principal_prepayments: 'Prepayments',
    new_funded: 'New funded',
    losses: 'Losses',
    charge_off: 'Charge-off',
    ineligible_buyback: 'Ineligible buyback',
    adjustment_increase: 'Upward adjustment',
    balance_adjustment: 'Balance adjustment',
    closing_balance: 'Closing',
    closing_contracts: 'Contracts',
    // Income, shown as a second column group after the balance columns (tester decision 2).
    income_group: 'Income (not part of the balance)',
    interest_collections: 'Interest collections',
    prepayment_penalties: 'Prepayment penalties',
    other_interest: 'Other interest',
    // The one income figure, when no month of the extraction carries the split.
    interest: 'Interest',
    // The same figure on months without the split, when other months carry it.
    interest_earlier: 'Interest (earlier reports)',
    interest_earlier_note: 'Months published before the split show one Interest figure, which can include prepayment penalties.',
  },
  contracts: {
    opening: 'Opening',
    closing: 'Closing',
    change_abs: 'Change',
    change_pct: 'Change %',
    prior_closing_contracts: 'Prior closing contracts',
  },
  aging: {
    period: 'Period',
    current_0_30: '0–30 days',
    days_31_60: '31–60',
    days_61_90: '61–90',
    payment_deferral: 'Payment deferral',
    written_off: 'Written off',
    closing_balance: 'Closing',
    cumulative_net_losses: 'CNL',
    reconciles: 'Reconciles',
  },
  losses: {
    period: 'Vintage',
    annual_period: 'Annual period',
    semi_annual_period: 'Semi-annual period',
    advance_range: 'Advances',
    tranches: 'Tranches',
    tranches_originated: 'Tranches originated',
    original_finance_contract_npv: 'Original NPV',
    original_finance_contract_nbv: 'Original NBV',
    tranche_balance_funded: 'Balance funded',
    period_original_balance: 'Period original balance',
    gross_losses: 'Gross losses',
    actual_recoveries: 'Recoveries',
    estimated_recoveries: 'Est. recoveries',
    current_period_losses: 'Current period losses',
    losses_allocated: 'Losses allocated',
    period_cumulative_net_losses: 'Period CNL',
    cumulative_net_losses: 'CNL',
    cnl_ratio_pct: 'CNL ratio',
    cnl_ratio_reported_pct: 'Reported ratio',
    cnl_limit: 'Limit',
    event_of_default_trigger_pct: 'Default trigger',
    spread_pct: 'Spread',
    cnl_within_limit: 'Within',
    cnl_limit_is_exception: 'Limit by exception',
  },
  covenants: {
    legal_ref: 'Ref',
    description: 'Test',
    kind: 'Kind',
    current_value: 'Value',
    threshold: 'Threshold',
    status: 'Status',
    reported_triggered: 'Report says',
  },
  ratios: {
    group: 'Group',
    label: 'Ratio',
    value: 'Value',
    vintage: 'Vintage',
  },
  ratio_history: {
    month: 'Month',
    delinquency_ratio_pct: 'Delinquency',
    monthly_delinquency_ratio_pct: 'Monthly delinquency',
    rolling_3month_loss_ratio_pct: 'Rolling 3-mo loss',
    rolling_12month_loss_ratio_pct: 'Rolling 12-mo loss',
    loss_ratio_pct: 'Loss ratio',
    rvl_ratio_pct: 'RVL ratio',
    interest_coverage_ratio: 'ICR',
    debt_equity_ratio: 'Leverage',
    total_equity: 'Total equity',
  },
} as const

export type Labels = { [S in keyof typeof LABELS]: { [K in keyof (typeof LABELS)[S]]: string } }
type Override = { [S in keyof Labels]?: Partial<Labels[S]> }

const PORTFOLIO_ADJUSTMENT: Override = { rollforward: { charge_off: 'Adjustment to portfolio (−)', adjustment_increase: 'Adjustment to portfolio (+)' } }

/** Names by document layout (extraction meta.layout, else meta.template_id). A layout not listed keeps LABELS. */
export const LAYOUT_LABELS: Record<string, Override> = {
  // One printed column "Adjustment to Portfolio (+/-)".
  'move-trust-settrep-guarantor-v1': PORTFOLIO_ADJUSTMENT,
  'move-trust-settrep-multicurrency-v1': PORTFOLIO_ADJUSTMENT,
  // One printed column "NBV Adjustment (+/-)".
  'move-trust-settrep-standard-v1': { rollforward: { charge_off: 'NBV adjustment (−)', adjustment_increase: 'NBV adjustment (+)' } },
  // Page 2 column i "Original Advance NPV Adjustment".
  'fpil-2.0-settrep-v1': { rollforward: { charge_off: 'NPV adjustment' } },
  // The servicer report prints "Charge-Off Contracts" and "Tranche Contract Balance Adjustment": LABELS as they are.
}

/** `effective` of DealLabels: catalogue key ("rollforward.charge_off") to the name to show for the deal. */
export type EffectiveLabels = Readonly<Record<string, string>>

/** Prose in LABELS that is not a row or column name. Not in contracts/labels.json and never replaced by a deal label. */
export const PROSE_KEYS: ReadonlySet<string> = new Set(['balances.of_which', 'rollforward.income_group', 'rollforward.interest_earlier', 'rollforward.interest_earlier_note'])

/** The deal's name for a catalogue key, when the API returned one. */
export function dealName(effective: EffectiveLabels | undefined, key: string | null | undefined): string | undefined {
  if (!effective || !key || PROSE_KEYS.has(key)) return undefined
  const v = effective[key]
  return typeof v === 'string' && v.trim() ? v : undefined
}

function builtIn(ex?: Pick<Extraction, 'meta'>): Labels {
  const meta = (ex?.meta ?? {}) as { layout?: unknown; template_id?: unknown }
  const id = typeof meta.layout === 'string' ? meta.layout : typeof meta.template_id === 'string' ? meta.template_id : ''
  const over = LAYOUT_LABELS[id]
  if (!over) return LABELS
  const out = { ...LABELS } as { -readonly [S in keyof Labels]: Labels[S] }
  for (const s of Object.keys(over) as (keyof Labels)[]) Object.assign(out, { [s]: { ...LABELS[s], ...over[s] } })
  return out
}

/** The names to show: effective[key] where the API returned one, else the layout's name, else LABELS. */
export function labelsFor(ex?: Pick<Extraction, 'meta'>, effective?: EffectiveLabels): Labels {
  const base = builtIn(ex)
  if (!effective) return base
  let out: Record<string, Record<string, string>> | null = null
  for (const s of Object.keys(base) as (keyof Labels)[]) {
    const names = base[s] as Record<string, string>
    for (const k of Object.keys(names)) {
      const v = dealName(effective, `${s}.${k}`)
      if (v === undefined || v === names[k]) continue
      out ??= { ...base }
      if (out[s] === names) out[s] = { ...names }
      out[s][k] = v
    }
  }
  return (out as Labels | null) ?? base
}

// Where a value of the deal object is named in the catalogue. The panel (components/ExtractedValues.tsx) reads the same
// keys for the same pointers.
const ROOT_SECTION: Record<string, keyof Labels> = {
  tranche_balance: 'balances', tranche_amount: 'balances', program: 'balances', warehouse: 'balances', total_enhancement: 'balances',
  period_history: 'rollforward', contracts: 'contracts', aging_history: 'aging', cnl_by_period: 'losses', covenants: 'covenants',
  financial_ratios: 'ratios', ratio_history: 'ratio_history',
}
const WHOLE: Record<string, string> = {
  '/prior_closing_tranche_balance': 'balances.prior_closing_balance', '/prior_closing_contracts': 'contracts.prior_closing_contracts',
}
const ROOT_GROUP: Record<string, string> = {
  tranche_balance: 'balances.tranche_balance', tranche_amount: 'balances.tranche_amount', program: 'balances.facility',
  warehouse: 'balances.warehouse', total_enhancement: 'balances.enhancement',
}
const isIndex = (t: string) => /^\d+$/.test(t)

/** The catalogue key that names a value: "/period_history/3/charge_off" → "rollforward.charge_off". Null for a row, a
 * group, or a value the panel has no name for. */
export function labelKey(ptr: string): string | null {
  if (WHOLE[ptr]) return WHOLE[ptr]
  const toks = ptr.split('/').slice(1)
  const section = ROOT_SECTION[toks[0]]
  const fields = toks.slice(1).filter(t => !isIndex(t))
  if (!section || fields.length !== 1 || isIndex(toks[toks.length - 1])) return null
  const key = `${section}.${fields[0]}`
  return Object.prototype.hasOwnProperty.call(LABELS[section], fields[0]) && !PROSE_KEYS.has(key) ? key : null
}
/** The catalogue key of the group a pointer starts in ("/program/…" → "balances.facility"), if it has one. */
export const groupKey = (root: string): string | null => ROOT_GROUP[root] ?? null

/** The built-in name of a value (layout name, else LABELS), as the panel shows it without deal labels. */
export function builtInName(ex: Pick<Extraction, 'meta'> | undefined, ptr: string): string | undefined {
  const key = labelKey(ptr)
  if (!key) return undefined
  const [s, k] = key.split('.')
  return (builtIn(ex) as Record<string, Record<string, string>>)[s]?.[k]
}
