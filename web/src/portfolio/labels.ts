/** Wave F, tester decision 1: the deal page takes its row and column names from the deal's labels
 * (PublishedDeal.labels: every key of contracts/labels.json with the name to show for this deal).
 *
 * One rule for every name: the page keeps its own wording unless the deal's name for the key differs from the
 * catalogue default, i.e. it is a SetRep layout name or a name a TAO Admin set for the deal. So a page with no
 * labels, or with labels that are all defaults, reads exactly as before. Names only: no number is touched. */
import raw from '@contracts/labels.json?raw'

export type Labels = Record<string, string> | null | undefined

type Catalogue = { keys: { key: string; group: string; default: string }[] }
/** Catalogue key -> default name, read from contracts/labels.json (the same file the API serves names from). */
export const LABEL_DEFAULTS: Record<string, string> = Object.fromEntries((JSON.parse(raw) as Catalogue).keys.map(k => [k.key, k.default]))

/** Deal-page element -> catalogue key. The element is named by where its number sits in the published deal
 * (`<record>.<field>`, list indexes dropped), which is also how a data correction names its field, so the
 * Data corrections table uses this same table. A name not listed here has no catalogue key and stays as it is. */
export const LABEL_KEYS: Record<string, string> = {
  // Balances card
  'tranche_balance.opening': 'balances.opening',
  'tranche_balance.principal': 'balances.principal',
  'tranche_balance.principal_prepayments': 'balances.principal_prepayments',
  'tranche_balance.losses': 'balances.losses',
  // The catalogue names charge-off once, in the roll-forward; the card row is the same line for this period.
  'tranche_balance.charge_off': 'rollforward.charge_off',
  'tranche_balance.closing': 'balances.closing',
  'tranche_balance.interest': 'balances.interest',
  'tranche_balance.interest_collections': 'balances.interest_collections',
  'tranche_balance.prepayment_penalties': 'balances.prepayment_penalties',
  'tranche_balance.other_interest': 'balances.other_interest',
  'tranche_balance.recoveries': 'balances.recoveries',
  // Facility and contracts card
  'contracts.opening': 'contracts.opening',
  'contracts.closing': 'contracts.closing',
  'program.program_limit': 'balances.program_limit',
  'program.program_amount': 'balances.program_amount',
  'program.unused_facility': 'balances.unused_facility',
  'program.maximum_program_limit': 'balances.maximum_program_limit',
  'warehouse.maximum_warehouse_facility_limit': 'balances.maximum_warehouse_facility_limit',
  'warehouse.closing_advances_outstanding': 'balances.closing_advances_outstanding',
  // Balance history columns
  'period_history.period': 'rollforward.period',
  'period_history.opening_balance': 'rollforward.opening_balance',
  'period_history.principal': 'rollforward.principal',
  'period_history.principal_prepayments': 'rollforward.principal_prepayments',
  'period_history.losses': 'rollforward.losses',
  'period_history.charge_off': 'rollforward.charge_off',
  'period_history.closing_balance': 'rollforward.closing_balance',
  'period_history.closing_contracts': 'rollforward.closing_contracts',
  'period_history.interest': 'rollforward.interest',
  'period_history.interest_collections': 'rollforward.interest_collections',
  'period_history.prepayment_penalties': 'rollforward.prepayment_penalties',
  'period_history.other_interest': 'rollforward.other_interest',
  // Aging columns
  'aging_history.period': 'aging.period',
  'aging_history.current_0_30': 'aging.current_0_30',
  'aging_history.days_31_60': 'aging.days_31_60',
  'aging_history.days_61_90': 'aging.days_61_90',
  'aging_history.written_off': 'aging.written_off',
  'aging_history.closing_balance': 'aging.closing_balance',
  'aging_history.reconciles': 'aging.reconciles',
  // Losses and CNL by vintage columns. Original balance and Cumulative net losses sit under different fields on
  // different deals; the column takes the name of the field the deal carries.
  'cnl_by_period.period': 'losses.period',
  'cnl_by_period.original_finance_contract_npv': 'losses.original_finance_contract_npv',
  'cnl_by_period.original_finance_contract_nbv': 'losses.original_finance_contract_nbv',
  'cnl_by_period.period_original_balance': 'losses.period_original_balance',
  'cnl_by_period.tranche_balance_funded': 'losses.tranche_balance_funded',
  'cnl_by_period.cumulative_net_losses': 'losses.cumulative_net_losses',
  'cnl_by_period.period_cumulative_net_losses': 'losses.period_cumulative_net_losses',
  'cnl_by_period.cnl_ratio_pct': 'losses.cnl_ratio_pct',
  'cnl_by_period.cnl_limit': 'losses.cnl_limit',
  'cnl_by_period.cnl_within_limit': 'losses.cnl_within_limit',
  // Borrower and portfolio ratios columns
  'financial_ratios.group': 'ratios.group',
  'financial_ratios.label': 'ratios.label',
  'financial_ratios.value': 'ratios.value',
  // Covenant tests columns
  'covenants.legal_ref': 'covenants.legal_ref',
  'covenants.description': 'covenants.description',
  'covenants.current_value': 'covenants.current_value',
  'covenants.threshold': 'covenants.threshold',
  'covenants.status': 'covenants.status',
  // Ratio history series
  'ratio_history.delinquency_ratio_pct': 'ratio_history.delinquency_ratio_pct',
  'ratio_history.monthly_delinquency_ratio_pct': 'ratio_history.monthly_delinquency_ratio_pct',
  'ratio_history.rolling_3month_loss_ratio_pct': 'ratio_history.rolling_3month_loss_ratio_pct',
  'ratio_history.rolling_12month_loss_ratio_pct': 'ratio_history.rolling_12month_loss_ratio_pct',
  'ratio_history.loss_ratio_pct': 'ratio_history.loss_ratio_pct',
  'ratio_history.rvl_ratio_pct': 'ratio_history.rvl_ratio_pct',
  'ratio_history.interest_coverage_ratio': 'ratio_history.interest_coverage_ratio',
  'ratio_history.debt_equity_ratio': 'ratio_history.debt_equity_ratio',
  'ratio_history.total_equity': 'ratio_history.total_equity',
  // Not on the deal page as a row or column; a data correction can name them.
  'tranche_balance.change_abs': 'balances.change_abs',
  'tranche_balance.change_pct': 'balances.change_pct',
  'contracts.change_abs': 'contracts.change_abs',
  'contracts.change_pct': 'contracts.change_pct',
  'program.program_utilization_pct': 'balances.program_utilization_pct',
  'warehouse.opening_advances_outstanding': 'balances.opening_advances_outstanding',
  'total_enhancement.total_enhancement_amount': 'balances.total_enhancement_amount',
  'total_enhancement.total_enhancement_pct': 'balances.total_enhancement_pct',
  'aging_history.cumulative_net_losses': 'aging.cumulative_net_losses',
  'cnl_by_period.gross_losses': 'losses.gross_losses',
}

/** The deal's name for a page element when it is a layout name or the deal's own label; undefined when the
 * element has no catalogue key, the deal carries no labels, or the name is the catalogue default. */
export function dealLabel(labels: Labels, element: string): string | undefined {
  const key = LABEL_KEYS[element]
  const v = key && labels ? labels[key] : undefined
  if (typeof v !== 'string') return undefined
  const name = v.trim()
  return name && name !== LABEL_DEFAULTS[key] ? name : undefined
}

/** The name to show for a page element: the deal's name (see dealLabel), else the page's own wording. */
export const nameFor = (labels: Labels, element: string, own: string): string => dealLabel(labels, element) ?? own
