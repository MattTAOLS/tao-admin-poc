/** The deal's row and column names (tester decision 1), fetched once per deal and handed down by context, so the
 * Extracted values panel and every text built from a pointer read the same names. A request that is loading or has
 * failed gives `undefined`: the built-in names of lib/labels.ts show, and nothing on the page waits for it. */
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

/** The names for one deal. Undefined while loading, after a failure, and for a moment after the deal changes.
 * `again`: a value that, when it changes, fetches the names again (a dialog opening). */
export function useDealLabelNames(dealSlug: string | undefined, enabled = true, again?: unknown): EffectiveLabels | undefined {
  const l = useLoad(
    () => reviewApi.dealLabels(dealSlug as string).then(d => ({ slug: dealSlug, names: effectiveOf(d) })).catch(() => undefined),
    [dealSlug, again], enabled && !!dealSlug,
  )
  return l.data && l.data.slug === dealSlug ? l.data.names : undefined
}
