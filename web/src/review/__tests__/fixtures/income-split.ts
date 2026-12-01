/** Tester decision 2 fixtures: the recorded Moneda Aug 2026 extraction (extraction-moneda.json, from before the
 * income split) with the wave F keys of contracts/extraction.schema.json added. The one deliberate change: an
 * existing `interest` value is split into parts that sum to it. `interest` itself and every other number stay.
 *   2026-05  99,028.01 = 98,000.00 + 1,028.01
 *   2026-06  95,209.55 = 94,000.00 + 1,209.55
 *   2026-07  91,131.30 = 90,000.00 + 1,131.30
 *   2026-08  86,704.51 = 85,000.00 + 1,704.51   (three parts: 85,000.00 + 1,000.00 + 704.51)
 * The new cells of the current month take the source entry of the Interest cell they were split from. */
import type { Extraction, Source } from '../../lib/types'
import extractionFx from './extraction-moneda.json'

type Split = { interest_collections: number; prepayment_penalties: number; other_interest?: number | null }
export const SPLITS: Record<string, Split> = {
  '2026-05': { interest_collections: 98000, prepayment_penalties: 1028.01 },
  '2026-06': { interest_collections: 94000, prepayment_penalties: 1209.55 },
  '2026-07': { interest_collections: 90000, prepayment_penalties: 1131.3 },
  '2026-08': { interest_collections: 85000, prepayment_penalties: 1704.51 },
}
export const CURRENT = '2026-08'
export const CURRENT_ROW = 3
export const THREE_PARTS: Required<Split> = { interest_collections: 85000, prepayment_penalties: 1000, other_interest: 704.51 }

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
type Rows = (Record<string, unknown> & { period: string })[]

/** `periods`: the months that carry the split. `current`: the split of the current month, when not SPLITS[CURRENT]. */
export function splitExtraction(periods: string[], current: Split = SPLITS[CURRENT]): Extraction {
  const ex = clone(extractionFx) as unknown as Extraction
  const deal = ex.deal as { period_history: Rows; tranche_balance: Record<string, unknown> }
  const sources = ex.sources as Record<string, Source>
  for (const [i, row] of deal.period_history.entries()) {
    if (!periods.includes(row.period)) continue
    const split = row.period === CURRENT ? current : SPLITS[row.period]
    Object.assign(row, split)
    if (row.period !== CURRENT) continue
    Object.assign(deal.tranche_balance, split)
    for (const [key, value] of Object.entries(split)) {
      if (value == null) continue
      const raw_text = value.toLocaleString('en-US', { minimumFractionDigits: 2 })
      sources[`/period_history/${i}/${key}`] = { ...sources[`/period_history/${i}/interest`], raw_text }
      sources[`/tranche_balance/${key}`] = { ...sources['/tranche_balance/interest'], raw_text }
    }
  }
  return ex
}

export const ALL_PERIODS = Object.keys(SPLITS)
