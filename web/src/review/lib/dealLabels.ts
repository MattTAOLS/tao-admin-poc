/** The deal's row and column names (tester decision 1), fetched once per deal and handed down by context, so the
 * Extracted values panel and every text built from a pointer read the same names. A request that is loading or has
 * failed gives `undefined`. The Extracted values card and the Correct a value dialog's value list stay in their
 * loading skeleton until the request has settled; after a failure they show the built-in names of lib/labels.ts.
 * Nothing else on the page waits for it. */
import { createContext, useContext } from 'react'
import { reviewApi } from './api'
import { useLoad } from './useLoad'
import type { EffectiveLabels } from './labels'

export const DealLabelsContext = createContext<EffectiveLabels | undefined>(undefined)
export const useDealLabels = () => useContext(DealLabelsContext)

/** `effective` of a DealLabels response as a plain key-to-name map; undefined when the body is not one. */
export function effectiveOf(body: unknown): EffectiveLabels | undefined {
  const e = (body as { effective?: unknown } | null | undefined)?.effective
  if (!e || typeof e !== 'object' || Array.isArray(e)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) out[k] = v
  return Object.keys(out).length ? out : undefined
}

/** Whether the names request of the page (or dialog) has settled: answered, or failed. A view that prints the
 * deal's names waits for this, so the built-in name is never shown and then swapped. True without a provider. */
export const DealLabelsSettledContext = createContext(true)
export const useDealLabelsSettled = () => useContext(DealLabelsSettledContext)

export type DealLabelsLoad = { names: EffectiveLabels | undefined; settled: boolean }

/** The names for one deal, and whether the request for them has settled. `names` is undefined while loading and
 * after a failure (the built-in names show then). `settled` is false from the moment the deal (or `again`) changes
 * until that request has answered or failed; it is never true for an earlier deal's answer.
 * `again`: a value that, when it changes, fetches the names again (a dialog opening). */
export function useDealLabelsLoad(dealSlug: string | undefined, enabled = true, again?: unknown): DealLabelsLoad {
  const l = useLoad(
    () => reviewApi.dealLabels(dealSlug as string).then(d => effectiveOf(d)).catch(() => undefined).then(names => ({ slug: dealSlug, again, names })),
    [dealSlug, again], enabled && !!dealSlug,
  )
  const mine = !!l.data && l.data.slug === dealSlug && l.data.again === again
  return { names: mine ? l.data!.names : undefined, settled: mine }
}

/** The names alone (see useDealLabelsLoad). */
export function useDealLabelNames(dealSlug: string | undefined, enabled = true, again?: unknown): EffectiveLabels | undefined {
  return useDealLabelsLoad(dealSlug, enabled, again).names
}
