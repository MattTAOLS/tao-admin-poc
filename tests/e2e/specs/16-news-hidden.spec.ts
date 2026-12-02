import { expect, test, type Page } from '@playwright/test'
import { Api, newsOn, tao } from '../lib/api'
import { STEP12, USERS } from '../lib/facts'
import { pageTitle, shot, signInAs, switchRole } from '../lib/ui'

/** Demo step 16 (wave H). News and adverse media are hidden in this version (Matt, 2026-12-01: the free news source
 * finds too little). The switch is Me.features.news, false unless the server runs with FEATURE_NEWS=1. With it off:
 * no screen shows or mentions news or adverse media, no page asks a news route, and Run now and Re-check are refused.
 * Runs last, after step 12e has switched company pages on for partners. Skipped on a stack with news on. */

const WORDS = /\bnews\b|adverse/i

/** Every request the page made to a news or adverse route while `fn` ran. */
async function newsRequests(page: Page, fn: () => Promise<void>): Promise<string[]> {
  const seen: string[] = []
  const on = (r: { url(): string }) => { if (/\/api\/v1\/(news\b|companies\/[^/]+\/(news|adverse)|adverse\b)/.test(r.url())) seen.push(r.url()) }
  page.on('request', on)
  try { await fn() } finally { page.off('request', on) }
  return seen
}

/** The page's main region says nothing about news or adverse media, in text or in a title, label or placeholder. */
async function expectNoNews(page: Page, label: string) {
  await page.waitForLoadState('networkidle').catch(() => {})
  const main = page.getByRole('main')
  await expect(main, `${label}: text`).not.toContainText(WORDS)
  const attrs = await main.locator('[title], [aria-label], [placeholder]').evaluateAll(els =>
    els.flatMap(e => ['title', 'aria-label', 'placeholder'].map(a => e.getAttribute(a) ?? '')).filter(Boolean))
  expect(attrs.filter(a => /\bnews\b|adverse/i.test(a)), `${label}: titles and labels`).toEqual([])
}

test('step 16: news and adverse media are hidden: no screen shows them, no page asks for them, runs are refused', async ({ page }) => {
  test.skip(await newsOn(), 'news is switched on in this stack (FEATURE_NEWS=1); this step checks the default, hidden state')
  test.setTimeout(5 * 60_000)
  const S = STEP12

  // The switch is off for every role, and the two routes that would start a search refuse.
  for (const role of ['tao_admin', 'tao_analyst', 'investor_viewer', 'manager_admin'] as const)
    expect((await new Api(role).get('/me')).body.features.news, `${role} features.news`).toBe(false)
  const runsBefore = ((await tao.get('/news/runs')).body as any[]).length
  for (const [route, body] of [['/news/runs', {}], ['/news/runs', { company_slug: S.essex.slug }], ['/news/recheck', {}]] as const) {
    const r = await tao.post(route, body)
    expect(r.status, `${route} ${JSON.stringify(body)}: ${JSON.stringify(r.body)}`).toBe(409)
    expect(r.body.code).toBe('feeds_off')
  }
  expect(((await tao.get('/news/runs')).body as any[]).length, 'no run row written').toBe(runsBefore)
  expect(((await tao.as(USERS.patel).get('/notifications')).body as any[]).filter(n => ['adverse_media', 'negative_news'].includes(n.kind))).toEqual([])

  await signInAs(page, 'tao_admin')
  const asked = await newsRequests(page, async () => {
    // Companies list: no news or adverse media column, filter or tile.
    await page.goto('/admin/companies')
    await expect(pageTitle(page)).toHaveText('Companies')
    await expect(page.getByRole('table').first().locator('tbody tr')).toHaveCount(S.companies)
    await expectNoNews(page, 'Companies')
    await shot(page, '16-companies-no-news')
    // An old link with the adverse media filter still lists every company.
    await page.goto('/admin/companies?adverse=to_review')
    await expect(page.getByRole('table').first().locator('tbody tr')).toHaveCount(S.companies)

    // Company profile: no Latest news, no Adverse media screening, no news search in the record.
    await page.goto(`/admin/companies/${S.essex.slug}`)
    await expect(page.locator('[data-field="tranche_balance.closing"]').first()).toBeVisible()
    await expect(page.locator('[id="news"]')).toHaveCount(0)
    await expect(page.locator('[id="adverse"]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Run now/ })).toHaveCount(0)
    await expectNoNews(page, 'Company profile')
    await shot(page, '16-company-profile-no-news', { fullPage: true })

    // System settings: no news sources, daily search, runs or re-check.
    await page.goto('/admin/settings/system')
    await expect(pageTitle(page)).toHaveText('System settings')
    await expect(page.getByRole('switch', { name: /Partners can see company pages/ })).toBeVisible()
    await expectNoNews(page, 'System settings')
    await shot(page, '16-system-settings-no-news', { fullPage: true })

    // Audit log, Profile, Notifications and Help.
    await page.goto('/admin/settings/users/audit?tab=platform')
    await expect(pageTitle(page)).toHaveText('Audit log')
    await expect(page.getByRole('combobox', { name: /Action/ }).first().locator('option').filter({ hasText: WORDS })).toHaveCount(0)
    await page.goto('/admin/settings/profile')
    await expect(pageTitle(page)).toHaveText('Profile')
    await expect(page.getByRole('checkbox', { name: 'Report published: in the portal', exact: true })).toBeEnabled()
    await expectNoNews(page, 'Profile')
    await page.goto('/admin/notifications')
    await expectNoNews(page, 'Notifications')
    await page.goto('/admin/help')
    await expect(page.getByRole('main')).toContainText(/companies/i)
    await expectNoNews(page, 'Help')

    // A partner sees the same: the investor's Companies list and a profile.
    await switchRole(page, 'investor_viewer')
    await page.goto('/investor/companies')
    await expect(pageTitle(page)).toHaveText('Companies')
    await expectNoNews(page, 'Investor Companies')
    await page.goto(`/investor/companies/${S.essex.slug}`)
    await expect(page.locator('[data-field="tranche_balance.closing"]').first()).toBeVisible()
    await expectNoNews(page, 'Investor company profile')
    await page.goto('/investor/help')
    await expectNoNews(page, 'Investor Help')
  })
  expect(asked, 'requests to news or adverse routes').toEqual([])
})
