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
test('The card reader precedes the gate and the raised arm clears the lane', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  const canvas = page.locator('.scene canvas')
  await expect(canvas).toHaveAttribute('aria-label', 'Q 7 · N 8 · X 48 m')
  const symbols = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const { width, height } = el
      const pixels = el.getContext('2d')!.getImageData(0, 0, width, height).data
      // Locate the symbols on the rendered plan without assuming a fixed zoom or screen size.
      const bounds = (color: number) => {
        let left = width,
          right = -1,
          top = height,
          bottom = -1
        for (let i = 0; i < pixels.length; i += 4) {
          if (((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]) !== color) continue
          const x = (i / 4) % width,
            y = Math.floor(i / 4 / width)
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
        return { left, right, top, bottom }
      }
      return { reader: bounds(0xe7ad4f), arm: bounds(0xe4674c), green: bounds(0x8acc8a), height }
    })
  const closed = await symbols()
  expect(closed.reader.right).toBeGreaterThan(0)
  expect(closed.reader.right).toBeLessThan(closed.arm.left)
  expect(closed.arm.bottom - closed.arm.top).toBeGreaterThan(closed.height / 6)
  expect(closed.green.right).toBe(-1)
  await canvas.screenshot({ path: 'output/playwright/Gate-closed-' + page.viewportSize()!.width + '.png' })
  await page.getByLabel('เวลาเล่น').press('End')
  await expect(canvas).toHaveAttribute('aria-label', 'Q 0 · N 0 · X 0 m')
  const open = await symbols()
  expect(open.reader).toEqual(closed.reader)
  expect(open.green.left).toBeGreaterThan(open.reader.right)
  expect(open.green.left).toBeLessThanOrEqual(closed.arm.right)
  expect(open.green.right).toBeGreaterThanOrEqual(closed.arm.left)
  expect(open.arm.bottom - open.arm.top).toBeLessThan(12)
  await canvas.screenshot({ path: 'output/playwright/Gate-open-' + page.viewportSize()!.width + '.png' })
})

test('G08 C02 and Ivory views', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('./')
  await page.getByTestId('try-example').click()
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
  await page.getByTestId('scenario').selectOption({ label: 'ทางเลือกที่ 3 — บริการ 3 วินาที/คัน' })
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
  await page.getByRole('dialog').getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: 'Manual project setup' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Fresh')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('main h1')).toHaveText('Fresh')
  await shot(page, 'Empty')
  expect(errors).toEqual([])
})
