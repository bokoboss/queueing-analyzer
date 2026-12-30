import { test, expect } from '@playwright/test'

test('tiny theory waits are readable in both languages and the calculation keeps the precise value', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await page.getByTestId('nav-quick').click()
  const tiny = page.locator('.q-sensitivity button[aria-label^="c=10, λ=30, Wq"]')
  await expect(tiny).toHaveText('น้อยกว่า 0.001')
  await expect(tiny).toHaveAccessibleName(/น้อยกว่า 0\.001/)
  await page.getByTestId('language').click()
  await expect(tiny).toHaveText('Less than 0.001')
  await tiny.click()
  await expect(page.locator('.q-point')).toContainText(/e-\d+/)
})

test('comparison shows the default metric once and hints when further columns can be scrolled into view', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await page.getByTestId('try-example').click()
  await page.getByTestId('nav-compare').click()
  const table = page.locator('.compare-analysis')
  const headers = table.getByRole('columnheader')
  await expect(headers).toHaveCount(8)
  await expect(table.getByRole('columnheader', { name: /peak/i })).toHaveCount(1)
  const wrap = table.locator('.table-wrap')
  const hint = table.getByText(/Scroll horizontally/)
  await expect
    .poll(async () => hint.isVisible())
    .toBe(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth + 1))
  if (page.viewportSize()!.width === 390) {
    await expect(hint).toBeVisible()
    await wrap.focus()
    await wrap.evaluate((el) => (el.scrollLeft = el.scrollWidth))
    await expect(headers.last()).toBeInViewport()
  }
  await page.getByLabel('Comparison method').selectOption('quick')
  await expect(headers).toHaveCount(6)
  await expect(table.getByRole('columnheader', { name: /wait/i })).toHaveCount(1)
  await expect(table.locator('tbody tr').first().locator('td')).toHaveCount(6)
})

test('touch targets and the version remain legible on narrow screens', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toBeVisible()
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 750 })
    for (const target of await page
      .locator('.top button, .crumb button, .toolbar select, .player input, .player select')
      .all()) {
      const box = await target.boundingBox()
      if (box) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24)
    }
    expect(
      await page.locator('.brand sup').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(12)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      1,
    )
  }
})
