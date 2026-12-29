import { expect, test, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { writeFile } from 'node:fs/promises'

const path = './'
const capture = (page: Page, name: string) =>
  page.screenshot({
    animations: 'disabled',
    path: 'output/playwright/quick-' + name + '-' + page.viewportSize()?.width + '.png',
  })

async function openQuick(page: Page) {
  await page.goto(path)
  await page.getByTestId('try-example').click()
  await page.getByTestId('nav-quick').click()
  await expect(page.getByTestId('quick-Wq').locator('strong')).toHaveText('16')
}

test('U01/C01 · analytical recalculation, keyboard, probability tail, model and language', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openQuick(page)
  const inputs = page.locator('.quick-controls')
  const results = page.getByTestId('quick-results')
  const wait = page.getByTestId('quick-Wq').locator('strong')
  const arrival = inputs.getByLabel('อัตรามาถึงรวม λ')
  const model = inputs.getByLabel('แบบจำลอง', { exact: true })
  await expect(results.locator('.q-overview')).toContainText('(2/3)/(450−300)')
  await expect(results.locator('.q-chart svg')).toHaveCount(1)
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(0, 0)
  await capture(page, 'A01')
  const width = page.viewportSize()?.width
  if (width === 1440 || width === 390) {
    const audit = await new AxeBuilder({ page })
      .include('.page-quick')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    await writeFile(
      'output/playwright/axe-quick-' + width + '.json',
      JSON.stringify(audit.violations, null, 2),
    )
    expect(audit.violations.map((v) => [v.id, v.impact, v.nodes.length])).toEqual([])
  }
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).resolves.toBe(
    true,
  )
  await page.getByTestId('quick-Wq').click()
  await expect(page.getByRole('dialog')).toContainText('2/3')
  await capture(page, 'C01')
  await page.keyboard.press('Escape')
  const toggle = page.getByTestId('quick-toggle')
  if (await toggle.isVisible()) await toggle.click()
  await page.getByTestId('quick-preset').selectOption('A01')
  await model.selectOption('M/D/1')
  await expect(wait).toHaveCount(0)
  await page.getByTestId('run').click()
  await expect(wait).toHaveText('8')
  await expect(results.locator('.q-equation')).toContainText('ครึ่งหนึ่ง')
  await arrival.fill('')
  await expect(wait).toHaveCount(0)
  await expect(inputs.getByRole('alert')).toBeVisible()
  await arrival.fill('405')
  await model.selectOption('M/M/1')
  await arrival.press('Enter')
  const distribution = results.locator('.q-distribution')
  await expect(distribution.getByRole('button', { name: /^P\(N > 15\)/ })).toContainText('0.185302')
  await distribution.locator('summary').click()
  await distribution.getByRole('button', { name: 'N = 2', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('pn.2')
  await expect(page.getByRole('dialog')).toContainText('0.081')
  await page.keyboard.press('Escape')
  await distribution.locator('summary').click()
  await results.getByRole('button', { name: /Q · รอ/ }).click()
  await expect(distribution.getByRole('button', { name: /^P\(Q > 15\)/ })).toContainText('0.166772')
  await page.getByTestId('language').click()
  await expect(inputs.getByLabel('Model', { exact: true })).toBeVisible()
  await expect(results.getByRole('heading', { name: 'Occupancy distribution' })).toBeVisible()
  await page.mouse.move(0, 0)
  await capture(page, 'en')
  await results.locator('.q-distribution').scrollIntoViewIfNeeded()
  await capture(page, 'probabilities')
  await inputs.getByLabel('Total arrivals λ').fill('650')
  await page.getByTestId('run').click()
  await expect(wait).toHaveCount(0)
  await expect(results).toContainText('Unstable system')
  await results.getByRole('button', { name: /c=2, λ=650, Wq/ }).click()
  await expect(results.locator('.q-point')).toContainText('8.723')
  await results.locator('.q-point').scrollIntoViewIfNeeded()
  await capture(page, 'sensitivity')
  await results.getByRole('button', { name: 'Use these inputs' }).click()
  await page.getByTestId('run').click()
  await expect(wait).toHaveText('8.723')
  await inputs.getByLabel('Model', { exact: true }).selectOption('M/M/1/K')
  await inputs.getByLabel('Total arrivals λ').fill('450')
  await page.getByTestId('run').click()
  await expect(results.locator('.q-rates')).toContainText('0.167')
  await expect(wait).toHaveText('16')
  await inputs.getByLabel('System capacity K').fill('2050')
  await page.getByTestId('run').click()
  await expect(wait).toHaveText('8,196')
  await expect(results.locator('.q-sensitivity table')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  expect(errors).toEqual([])
})

test('U01 · import legacy input as text and ignore its cached result', async ({ page }) => {
  await page.goto(path)
  await page.getByTestId('projects').click()
  const input = page.getByTestId('import-json')
  const name = '<b data-bad="legacy">Imported</b>'
  const data = [{ name, model: 'MMk(c=2)', lambda: 650, mu: 450, k: 2, unitType: 'car', Wq_sec: 9183.81 }]
  await input.setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  await expect(page.locator('.quick-controls')).toBeVisible()
  await expect(page.locator('[data-bad="legacy"]')).toHaveCount(0)
  await expect(page.locator('body')).toContainText(name)
  await page.getByTestId('run').click()
  await expect(page.getByTestId('quick-Wq').locator('strong')).toHaveText('8.723')
  await expect(page.getByTestId('quick-results')).not.toContainText('9183.81')
  await capture(page, 'legacy')
})
