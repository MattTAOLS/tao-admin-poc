/** A news run's errors in plain words (wave F, tester item T-14). The worker gives every error a `code`; the screen
 * prints one sentence per distinct code and source and keeps the raw messages as detail. The sentences are fixed: the
 * admin News runs list prints the same ones. Runs from before wave F have no code and read as "other". */
import type { NewsRun } from './types'

export type RunError = NewsRun['errors'][number]

const SOURCE_NAMES: Record<string, string> = { google_news: 'Google News', gdelt: 'GDELT', worker: 'the news worker' }

/** The name a source goes by in a sentence: Google News, GDELT, the news worker; any other source by its own name. */
export const sourceName = (source: string): string => SOURCE_NAMES[source] ?? source

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** One plain sentence for one error. */
export function problemSentence(e: Pick<RunError, 'source' | 'code'>): string {
  const name = sourceName(e.source)
  // At the start of a sentence a name of ours takes a capital ("The news worker did not answer."); a source's own name stays as given.
  const Name = e.source in SOURCE_NAMES ? upperFirst(name) : name
  switch (e.code) {
    case 'rate_limited': return `${Name} asked us to slow down, so some searches were skipped. Try again in a few minutes.`
    case 'source_down': return `${Name} did not answer.`
    case 'page_unreadable': return 'An article page could not be read, so its date is not confirmed.'
    case 'check_unavailable': return 'The story check could not run. Those stories are checked on the next run.'
    case 'no_credentials': return `${Name} is not set up on this server.`
    default: return `Something else went wrong with ${name}.`
  }
}

/** One sentence per distinct code and source, in the order the problems first happened. */
export function problemSentences(errors: readonly RunError[] | null | undefined): string[] {
  return [...new Set((errors ?? []).map(problemSentence))]
}

/** The raw messages for the "Details" disclosure: source, company when there is one, and the message; repeats once. */
export function problemDetails(errors: readonly RunError[] | null | undefined): string[] {
  return [...new Set((errors ?? []).map(e => `${e.source}${e.company_slug ? ` (${e.company_slug})` : ''}: ${e.message}`))]
}
