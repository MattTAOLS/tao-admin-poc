import { expect, test } from '@playwright/test'
import { analyst, Api, findings, findUpload, mustFindUpload, tao, waitSettled } from '../lib/api'
import { DEALS, MOVE, STEP15, samplePath, type DealKey } from '../lib/facts'
import { record } from '../lib/measure'
import { openReview, pageTitle, shot, signInAs, switchRole } from '../lib/ui'

const investor = new Api('investor_viewer')

/** Demo step 15 (wave F, tester feedback).
 * 15a: the two reports the testers named, TLFC (Leases) and Dynamic Capital July 2026, extract with every source link
 *      verified (rule R23 raises nothing); a source link opens the larger page viewer inside the window; the
 *      roll-forward shows the income group.
 * 15b: Use template fills the Note to partners in Publish; the investor's deal page shows the income group; Upload
 *      report says where the deal stands.
 * 15c: labels per deal. A TAO Admin renames one column of TLFC (Leases) on the program record page; the name shows on
 *      the review page and the investor's deal page, with a master_change entry; an analyst reads the list only;
 *      partner roles get 403 on the master route. The label is then put back.
 * Runs after step 14; neither deal is uploaded by an earlier step. */
test.describe.configure({ mode: 'serial' })

const slugOf = (d: DealKey) => DEALS[d].slug
const SUM_TOL = 0.011

async function uploadAndSettle(d: DealKey, per: string, month: string) {
  expect(await findUpload(d, per), `${d} ${per} already uploaded: step 15 needs a fresh stack`).toBeUndefined()
  const r = await analyst.upload(slugOf(d), per, samplePath(d, month))
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  const { upload, seconds } = await waitSettled(r.body.id)
  record('extraction', { deal: d, period: per, pages: upload.page_count, seconds, status: upload.status, finding_counts: upload.finding_counts, via: 'api step 15' })
  expect(upload.status, `${d} ${per}`).toBe('needs_review')
  return upload
}

/** meta.source_links of an upload: every checked link verified, none failed, none left unchecked, and no R23 finding. */
async function expectLinksVerified(uploadId: string, label: string) {
  const ex = (await tao.get(`/uploads/${uploadId}/extraction`)).body
  const links = ex.meta?.source_links
  expect(links, `${label}: meta.source_links`).toBeTruthy()
  expect(links.checked, `${label}: links checked`).toBeGreaterThan(100)
  expect({ failed: links.failed, not_verifiable: links.not_verifiable, verified: links.verified }, `${label}: source links`)
    .toEqual({ failed: 0, not_verifiable: 0, verified: links.checked })
  expect((await findings(uploadId)).filter(f => f.rule_id === 'R23'), `${label}: R23 findings`).toEqual([])
  return ex
}

test('step 15a: the reported SetReps extract with every source link verified; page viewer and income group', async ({ page }) => {
  test.setTimeout(10 * 60_000)
  const l = STEP15.leases, d = STEP15.dynamic
  const ul = await uploadAndSettle(l.deal, l.period, l.month)
  const ud = await uploadAndSettle(d.deal, d.period, d.month)
  const exl = await expectLinksVerified(ul.id, l.dealName)
  await expectLinksVerified(ud.id, d.dealName)
  expect(ul.finding_counts.block, `${l.dealName} block findings`).toBe(0)

  // The income parts of the current month are read from the report, and they add up to the Interest figure.
  const row = exl.deal.period_history[exl.deal.period_history.length - 1]
  expect(row.period).toBe(l.period)
  for (const k of ['interest_collections', 'prepayment_penalties', 'other_interest']) expect(typeof row[k], `period_history ${k}`).toBe('number')
  expect(Math.abs(row.interest_collections + row.prepayment_penalties + row.other_interest - row.interest), 'income parts add up to interest').toBeLessThan(SUM_TOL)

  await signInAs(page, 'tao_admin')
  await openReview(page, ul.id)
  const n = (v: number) => v.toLocaleString('en-US')
  const line = page.getByTestId('source-links')
  await expect(line).toContainText(`Source links: ${n(exl.meta.source_links.verified)} of ${n(exl.meta.source_links.checked)} verified`)
  await expect(line).toContainText('Verified')
  await line.scrollIntoViewIfNeeded()
  await shot(page, '15-source-links-verified')

  // The roll-forward carries the income group beside the balance columns.
  const group = page.getByTestId('column-group').filter({ hasText: STEP15.incomeGroup }).first()
  await group.scrollIntoViewIfNeeded()
  await expect(group).toBeVisible()
  await shot(page, '15-rollforward-income-group')

  // A covenant source link opens the larger page viewer, and the viewer stays inside the window.
  const link = page.getByRole('region', { name: /^Covenants/ }).getByRole('button', { name: /^p\. \d+: Covenant .*, open /i }).first()
  await link.scrollIntoViewIfNeeded()
  await link.click()
  const viewer = page.getByRole('dialog', { name: /^Report page \d+ of \d+/ })
  await expect(viewer).toBeVisible()
  await expect(viewer.locator('img').first()).toBeVisible()
  const box = (await viewer.boundingBox())!
  const vp = page.viewportSize()!
  expect(box.x, 'viewer left edge').toBeGreaterThanOrEqual(0)
  expect(box.y, 'viewer top edge').toBeGreaterThanOrEqual(0)
  expect(box.x + box.width, 'viewer right edge').toBeLessThanOrEqual(vp.width)
  expect(box.y + box.height, 'viewer bottom edge').toBeLessThanOrEqual(vp.height)
  expect(box.width, 'viewer width').toBeGreaterThan(vp.width * 0.9)
  await shot(page, '15-page-viewer-large')
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
})

test('step 15b: Use template fills the note, the report is published, the investor sees the income group', async ({ page }) => {
  test.setTimeout(5 * 60_000)
  const l = STEP15.leases
  const u = await mustFindUpload(l.deal, l.period, 'needs_review')
  await signInAs(page, 'tao_admin')
  await openReview(page, u.id)
  await page.getByRole('region', { name: 'Decision' }).getByRole('button', { name: 'Publish to partner…' }).click()
  const pub = page.getByRole('dialog', { name: 'Publish to partner' })
  const note = pub.getByLabel(/^Note to partners/)
  await expect(note).toHaveValue('')
  await pub.getByTestId('tpl-bar').getByRole('button', { name: /^Use template/ }).first().click()
  await expect(note).not.toHaveValue('')
  const text = await note.inputValue()
  expect(text, 'the template names the deal').toContain(l.dealName)
  await expect(pub.getByTestId('tpl-open-fields'), 'no field left in braces').toHaveCount(0)
  await shot(page, '15-publish-use-template')
  await pub.getByRole('button', { name: 'Approve and publish' }).click()
  await expect(page.getByText('Published to partner').first()).toBeVisible()

  // The investor's deal page: the same income parts, in their own group, equal to the published object.
  const body = (await investor.get(`/published/programs/${MOVE.program}/deals/${slugOf(l.deal)}?period=${l.period}`)).body
  const row = body.period_history[body.period_history.length - 1]
  expect(typeof row.interest_collections, 'published interest_collections').toBe('number')
  await switchRole(page, 'investor_viewer')
  await page.goto(`/investor/portfolio/${MOVE.program}/deals/${slugOf(l.deal)}?period=${l.period}`)
  const history = page.getByRole('region', { name: 'Balance history' })
  await history.scrollIntoViewIfNeeded()
  await expect(history).toContainText(STEP15.incomeGroup)
  await expect(history.getByRole('columnheader', { name: 'Interest collections' })).toBeVisible()
  await expect(history.getByRole('columnheader', { name: 'Prepayment penalties' })).toBeVisible()
  const i = body.period_history.length - 1
  await expect(history.locator(`[data-field="period_history.${i}.interest_collections"]`)).toBeVisible()
  // The table scrolls sideways at 1440 px: bring the income columns into the picture.
  await history.getByRole('columnheader', { name: 'Prepayment penalties' }).scrollIntoViewIfNeeded()
  await shot(page, '15-partner-income-group')

  // Upload report says where the deal stands before the next file is chosen.
  await switchRole(page, 'tao_analyst')
  await page.goto('/admin/uploads/new')
  await expect(pageTitle(page)).toHaveText('Upload report')
  await page.getByLabel('Deal').selectOption(slugOf(l.deal))
  const standing = page.getByRole('status', { name: 'Where this deal stands' })
  await expect(standing).toContainText('Last published: Jul 2026')
  await expect(standing).toContainText('Newest period uploaded: Jul 2026')
  await expect(page.getByLabel('Collection period')).toHaveValue('2026-08')
  await shot(page, '15-upload-where-deal-stands')
})

test('step 15c: a TAO Admin renames a column of one deal; review and partner pages show it; then it is put back', async ({ page }) => {
  test.setTimeout(5 * 60_000)
  const l = STEP15.leases, lab = STEP15.label
  const slug = slugOf(l.deal)
  const u = await mustFindUpload(l.deal, l.period, 'published')
  const before = (await tao.get(`/master/deals/${slug}/labels`)).body
  expect(before.labels, 'no own label yet').toEqual({})
  expect(before.effective[lab.key]).toBe(lab.standard)

  await signInAs(page, 'tao_admin')
  const recordUrl = `/admin/partners/investor/programs/${MOVE.program}`
  await page.goto(recordUrl)
  await page.getByRole('button', { name: `Labels of ${l.dealName}` }).click()
  let dlg = page.getByRole('dialog', { name: `Labels · ${l.dealName}` })
  await expect(dlg).toContainText(before.layout)
  await dlg.getByLabel('Find a name').fill(lab.standard)
  await dlg.getByLabel(`Name for ${lab.standard} (${lab.group})`, { exact: true }).fill(lab.own)
  await dlg.getByLabel(/^Reason/).fill(STEP15.labelReason)
  await shot(page, '15-labels-dialog')
  await dlg.getByRole('button', { name: 'Save 1 name' }).click()
  await expect(dlg.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await dlg.getByRole('button', { name: 'Close' }).first().click()

  const after = (await tao.get(`/master/deals/${slug}/labels`)).body
  expect(after.labels).toEqual({ [lab.key]: lab.own })
  expect(after.effective[lab.key]).toBe(lab.own)
  const mc = ((await tao.get('/audit?scope=platform&action=master_change')).body as any[]).find(x => x.reason === STEP15.labelReason)
  expect(mc, 'master_change entry for the label').toBeTruthy()
  expect(JSON.stringify(mc.detail)).toContain(lab.own)

  // The review page and the investor's deal page use the deal's own name; the published object carries it.
  await openReview(page, u.id)
  await expect(page.getByRole('columnheader', { name: lab.own }).first()).toBeVisible()
  await page.getByRole('columnheader', { name: lab.own }).first().scrollIntoViewIfNeeded()
  await shot(page, '15-label-on-review')
  const pubBody = (await investor.get(`/published/programs/${MOVE.program}/deals/${slug}?period=${l.period}`)).body
  expect(pubBody.labels[lab.key]).toBe(lab.own)
  await switchRole(page, 'investor_viewer')
  await page.goto(`/investor/portfolio/${MOVE.program}/deals/${slug}?period=${l.period}`)
  const history = page.getByRole('region', { name: 'Balance history' })
  await history.scrollIntoViewIfNeeded()
  await expect(history.getByRole('columnheader', { name: lab.own })).toBeVisible()
  await shot(page, '15-label-on-partner-page')

  // Another deal of the program keeps the standard name.
  const other = (await tao.get(`/master/deals/${slugOf(STEP15.dynamic.deal)}/labels`)).body
  expect(other.effective[lab.key]).toBe(lab.standard)

  // An analyst reads the list and cannot save; partner roles do not reach the master route.
  await switchRole(page, 'tao_analyst')
  await page.goto(recordUrl)
  await page.getByRole('button', { name: `Labels of ${l.dealName}` }).click()
  dlg = page.getByRole('dialog', { name: `Labels · ${l.dealName}` })
  await expect(dlg.getByRole('note')).toContainText('Read only. Only TAO Admin can change labels.')
  await expect(dlg.getByRole('button', { name: /^Save/ })).toHaveCount(0)
  await shot(page, '15-labels-analyst-read-only')
  expect((await analyst.put(`/master/deals/${slug}/labels`, { labels: { [lab.key]: 'analyst tries' }, reason: 'analyst tries a label change' })).status).toBe(403)
  expect((await investor.get(`/master/deals/${slug}/labels`)).status).toBe(403)
  expect((await new Api('manager_admin').put(`/master/deals/${slug}/labels`, { labels: { [lab.key]: 'manager tries' }, reason: 'manager tries a label change' })).status).toBe(403)

  // Put the standard name back, so the pages after this step read as before.
  const reset = await tao.put(`/master/deals/${slug}/labels`, { labels: { [lab.key]: null }, reason: STEP15.resetReason })
  expect(reset.status, JSON.stringify(reset.body)).toBe(200)
  expect(reset.body.labels).toEqual({})
  expect(reset.body.effective[lab.key]).toBe(lab.standard)
})
