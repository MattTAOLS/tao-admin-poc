import { expect, test } from '@playwright/test'
import { pageTitle, shot } from '../lib/ui'

/** Demo step 17 (wave I). The front page stands before the app. Google sign-in is not switched on yet (Matt,
 * 2026-12-02: after tester feedback): the button opens the app for anyone, as the role switcher did before, and the
 * page says so. Entering is remembered for the browser; Sign out in the user card menu brings the front page back.
 * This spec does not use signInAs, which starts past the front page. */

test('step 17: the front page comes first; its button opens the app; Sign out returns to it', async ({ page, context }) => {
  const api: string[] = []
  page.on('request', r => { if (r.url().includes('/api/v1/')) api.push(r.url()) })

  // A deep link shows the front page, and the page asks the API nothing.
  await page.goto('/admin/uploads/queue')
  const enter = page.getByRole('button', { name: 'Continue with Google' })
  await expect(enter).toBeVisible()
  await expect(page).toHaveTitle('TAO Admin · Sign in')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('TAO Admin')
  await expect(page.getByText('A TAO Solutions product')).toBeVisible()
  await expect(page.getByText('Google sign-in is not switched on yet. This button opens the app.')).toBeVisible()
  await expect(page.getByTestId('role-switcher')).toHaveCount(0)
  await page.waitForLoadState('networkidle').catch(() => {})
  expect(api, 'API calls made by the front page').toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll').toBe(true)
  await shot(page, '17-front-page')

  // The button opens the app at the address asked for, and the choice is remembered.
  await enter.click()
  await expect(pageTitle(page)).toHaveText('Approval queue')
  await expect(page.getByTestId('role-switcher')).toBeVisible()
  expect(await page.evaluate(() => window.localStorage.getItem('tao.entered'))).toBe('1')
  await page.reload()
  await expect(pageTitle(page)).toHaveText('Approval queue')

  // Another tab of the same browser opens the app directly.
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByTestId('role-switcher')).toBeVisible()
  await expect(other.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0)

  // Sign out: the front page is back, in this tab and in the other one.
  await page.getByTestId('role-switcher').click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(enter).toBeVisible()
  await expect(other.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
  expect(await page.evaluate(() => window.localStorage.getItem('tao.entered'))).toBeNull()
})
