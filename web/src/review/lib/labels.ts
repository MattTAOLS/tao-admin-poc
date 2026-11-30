/** Every row and column name of Extracted values, in one place. `labelsFor(ex)` is the only way the panel reads a
 * name, so a later per-deal label override (tester feedback decision 1) replaces names here and nowhere else.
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

export function labelsFor(ex?: Pick<Extraction, 'meta'>): Labels {
  const meta = (ex?.meta ?? {}) as { layout?: unknown; template_id?: unknown }
  const id = typeof meta.layout === 'string' ? meta.layout : typeof meta.template_id === 'string' ? meta.template_id : ''
  const over = LAYOUT_LABELS[id]
  if (!over) return LABELS
  const out = { ...LABELS } as { -readonly [S in keyof Labels]: Labels[S] }
  for (const s of Object.keys(over) as (keyof Labels)[]) Object.assign(out, { [s]: { ...LABELS[s], ...over[s] } })
  return out
}
