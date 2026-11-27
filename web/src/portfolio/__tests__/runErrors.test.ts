/** The plain sentences for a news run's errors (wave F, T-14). The wording is fixed: the admin News runs list prints
 * the same sentences. */
import { describe, it, expect } from 'vitest'
import { problemDetails, problemSentence, problemSentences, sourceName } from '../companies/runErrors'

const e = (source: string, code?: string, message = 'raw', company_slug: string | null = null) => ({ source, code, message, company_slug })

describe('news run problems in plain words', () => {
  it('names the sources', () => {
    expect(sourceName('google_news')).toBe('Google News')
    expect(sourceName('gdelt')).toBe('GDELT')
    expect(sourceName('worker')).toBe('the news worker')
    expect(sourceName('event_registry')).toBe('event_registry')       // any other source by its own name
  })

  it('has one fixed sentence per code', () => {
    expect(problemSentence(e('gdelt', 'rate_limited'))).toBe('GDELT asked us to slow down, so some searches were skipped. Try again in a few minutes.')
    expect(problemSentence(e('google_news', 'source_down'))).toBe('Google News did not answer.')
    expect(problemSentence(e('google_news', 'page_unreadable'))).toBe('An article page could not be read, so its date is not confirmed.')
    expect(problemSentence(e('claude', 'check_unavailable'))).toBe('The story check could not run. Those stories are checked on the next run.')
    expect(problemSentence(e('event_registry', 'no_credentials'))).toBe('event_registry is not set up on this server.')
    expect(problemSentence(e('gdelt', 'other'))).toBe('Something else went wrong with GDELT.')
  })

  it('reads a missing or unknown code as "other", and starts a sentence with a capital for the news worker', () => {
    expect(problemSentence(e('google_news'))).toBe('Something else went wrong with Google News.')
    expect(problemSentence(e('gdelt', 'brand_new_code'))).toBe('Something else went wrong with GDELT.')
    expect(problemSentence(e('worker'))).toBe('Something else went wrong with the news worker.')
    expect(problemSentence(e('worker', 'source_down'))).toBe('The news worker did not answer.')
  })

  it('prints one sentence per distinct code and source, in first-seen order', () => {
    const errors = [e('gdelt', 'rate_limited', 'a', 'x'), e('gdelt', 'rate_limited', 'b', 'y'), e('google_news', 'source_down'),
      e('gdelt', 'rate_limited', 'skip'), e('gdelt', 'source_down'), e('gdelt', 'page_unreadable'), e('google_news', 'page_unreadable')]
    expect(problemSentences(errors)).toEqual([
      'GDELT asked us to slow down, so some searches were skipped. Try again in a few minutes.',
      'Google News did not answer.',
      'GDELT did not answer.',
      'An article page could not be read, so its date is not confirmed.',      // no source in the sentence: once
    ])
    expect(problemSentences([])).toEqual([])
    expect(problemSentences(undefined)).toEqual([])
  })

  it('keeps the raw messages for Details, each once, with the source and the company', () => {
    expect(problemDetails([e('gdelt', 'rate_limited', 'slow down', 'tlfc'), e('gdelt', 'rate_limited', 'slow down', 'tlfc'), e('worker', undefined, 'stopped')]))
      .toEqual(['gdelt (tlfc): slow down', 'worker: stopped'])
  })
})
