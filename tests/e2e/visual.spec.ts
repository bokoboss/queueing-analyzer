import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { writeFile } from 'node:fs/promises'
async function shot(page: Page, key: string) {
  await page.evaluate(() => document.fonts.ready)
  const w = page.viewportSize()!.width
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'output/playwright/' + key + '-' + w + '.png', animations: 'disabled' })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    key + ' viewport overflow',
  ).toBeLessThanOrEqual(1)
  const targets: Record<string, number> = { Workbench: 1004, Alternatives: 1016, Report: 1000 }
  if (w === 1440 && targets[key]) {
    const size = page.viewportSize()!
    await page.setViewportSize({ width: w, height: targets[key] })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await page.screenshot({ path: 'output/playwright/' + key + '-matched.png', animations: 'disabled' })
    await page.setViewportSize(size)
  }
  if (w === 1440 && ['Workbench', 'Report', 'Alternatives', 'Export', 'Calculation'].includes(key)) {
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    await writeFile('output/playwright/axe-' + key + '.json', JSON.stringify(audit.violations, null, 2))
    expect
      .soft(
        audit.violations.map((v) => [v.id, v.impact, v.nodes.length]),
        key,
      )
      .toEqual([])
  }
}
test('G08 C02 and Ivory views', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('./')
  const metric = page.getByTestId('metric-peakM')
  await expect(metric).toContainText('48')
  await expect(page.locator('.scene canvas')).toHaveAttribute('aria-label', 'Q 7 · N 8 · X 48 m')
  await shot(page, 'Workbench')
  const w = page.viewportSize()!.width
  await page.getByTestId('metric-meanWait').click()
  await expect(page.getByRole('dialog')).toContainText('8100')
  await shot(page, 'Calculation')
  await page.keyboard.press('Escape')
  await page.getByLabel('Next event').click()
  await expect(page.locator('.scene canvas')).toHaveAttribute('aria-label', 'Q 6 · N 7 · X 42 m')
  await page.getByLabel('Previous event').click()
  await expect(page.locator('time')).toHaveText('17:00:18')
  await page.getByLabel('วิธีคำนวณกราฟ').click()
  await expect(page.getByRole('dialog')).toContainText('7 + 1')
  await page.keyboard.press('Escape')
  await page.getByLabel('เลือกกราฟ').selectOption('wait')
  await page.locator('.chart-panel summary').click()
  await page.locator('.chart-panel td button').first().click()
  await expect(page.getByRole('dialog')).toContainText('0 ≤ Wq < 1')
  await page.keyboard.press('Escape')
  await page.getByLabel('เลือกกราฟ').selectOption('risk')
  await page.locator('.chart-panel td button').last().click()
  await expect(page.getByRole('dialog')).toContainText('x = 48 m')
  await page.keyboard.press('Escape')
  await page.getByLabel('เลือกกราฟ').selectOption('x')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.getByTestId('nav-compare').click()
  await expect(page.locator('.barrow')).toHaveCount(4)
  await shot(page, 'Alternatives')
  await page.locator('.barrow').last().click()
  await expect(page.getByRole('dialog')).toContainText('24')
  await page.keyboard.press('Escape')
  await page.getByTestId('nav-report').click()
  await expect(page.locator('.sheet').first()).toContainText('48')
  await shot(page, 'Report')
  await page.getByTestId('open-export').click()
  await shot(page, 'Export')
  await page.keyboard.press('Escape')
  await page.getByTestId('nav-des').click()
  await page.getByTestId('scenario').selectOption({ label: 'G03' })
  await expect(metric).toContainText('24')
  await expect(page.getByTestId('metric-exceedMinutes').locator('strong')).toHaveText('0')
  await expect(page.locator('.alert')).toHaveCount(0)
  await shot(page, 'G03')
  if (w <= 980) await page.locator('.mobile-toggle').click()
  const st = page.getByLabel('เวลาบริการคงที่')
  await st.fill('0')
  await expect(page.getByTestId('run')).toBeDisabled()
  await expect(page.getByTestId('nav-report')).toBeDisabled()
  await expect(metric).toHaveCount(0)
  await shot(page, 'Error')
  await st.fill('8')
  await page.getByTestId('run').click()
  await expect(metric).toContainText('48')
  await page.getByTestId('language').click()
  await expect(page.locator('h1')).toHaveText('Gate queue')
  await shot(page, 'English')
  await page.getByTestId('projects').click()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Fresh')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('main h1')).toHaveText('Fresh')
  await shot(page, 'Empty')
  expect(errors).toEqual([])
})
