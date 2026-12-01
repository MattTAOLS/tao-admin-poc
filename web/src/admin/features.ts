/** Feature switches for the admin pages, read from the session (Me.features from GET /me), the way shell/App.tsx
 * reads them. Kept local so it can be swapped for the shell's useFeature('news') hook later. */
import { useSession } from '@/shell/session'
import type { AuditEntry } from './data'

/** News and adverse media. Off while /me is being read (null) and when the server says false. */
export function useNewsOn(): boolean {
  return useSession().features?.news === true
}

/** Audit actions that exist only for news and adverse media. */
export const NEWS_ACTIONS: readonly string[] = ['adverse_change', 'news_run', 'news_source_change']
/** Notification kinds that exist only for news and adverse media. */
export const NEWS_KINDS: readonly string[] = ['adverse_media', 'negative_news']
/** The setting behind the daily news search. */
export const NEWS_SETTING = 'company_feeds'

/** An audit entry about news: a news action, or a change to the news search setting. */
export const isNewsEntry = (e: Pick<AuditEntry, 'action' | 'detail'>): boolean =>
  NEWS_ACTIONS.includes(e.action) || (e.action === 'settings_change' && (e.detail as { key?: unknown } | null | undefined)?.key === NEWS_SETTING)
