import { expect, test, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ hasTouch: true, isMobile: true })

// Check before tapping. Playwright's automatic scroll can otherwise hide a clipped control.
async function visibleButtons(locator: Locator, count: number) {
  await expect(locator).toHaveCount(count)
  const clipped = await locator.evaluateAll((buttons) =>
    buttons
      .filter((button) => {
        const r = button.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return (
          r.left < 0 ||
          r.top < 0 ||
          r.right > innerWidth ||
          r.bottom > innerHeight ||
          r.height < 44 ||
          !button.contains(hit) ||
          button.scrollWidth > button.clientWidth + 1
        )
      })
      .map((button) => button.textContent),
  )
  expect(clipped).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('try-example').tap()
  await expect(page.getByTestId('metric-peakM')).toBeVisible()
  await page.getByTestId('nav-report').tap()
  await expect(page.getByTestId('report-options')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
})

test('Report shortcut, selection counts, chapter calculations and focus after opening a result', async ({
  page,
}) => {
  const shortcut = page.getByTestId('report-options')
  const panel = page.locator('#report-options')
  await visibleButtons(page.locator('.toolbar .report-shortcut, .toolbar [data-testid="open-export"]'), 2)
  await expect(shortcut).toContainText('17 / 17')
  await shortcut.tap()
  await expect(panel).toBeFocused()
  await expect(panel.locator('.sections')).toBeVisible()
  await expect(panel.getByRole('checkbox')).toHaveCount(17)
  await page.getByLabel('ขอบเขต', { exact: true }).selectOption('detail')
  await expect(shortcut).toContainText('23 / 23')
  expect(
    await panel.locator('.sections').evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1)
  await panel.getByRole('button', { name: 'ล้างการเลือก' }).tap()
  await expect(shortcut).toContainText('0 / 23')
  await expect(page.getByTestId('open-export')).toBeDisabled()
  await expect(panel.locator('button.primary')).toBeDisabled()
  await panel.getByRole('checkbox').last().tap()
  await expect(shortcut).toContainText('1 / 23')
  await expect(page.locator('.sheet')).toHaveAttribute('data-section', '23')
  await panel.getByRole('button', { name: 'เลือกทั้งหมด' }).tap()
  await expect(page.locator('.sheet')).toHaveCount(23)
  const method = (n: number) => page.locator('[data-section="' + n + '"] .report-calculation')
  const dialog = page.getByRole('dialog')
  for (const [chapter, metric] of [
    [1, 'peakM'],
    [9, 'arrivals'],
    [14, 'meanWait'],
    [15, 'exceed'],
    [16, 'timeX.p95'],
  ] as const) {
    await method(chapter).tap()
    await expect(dialog.locator('select')).toHaveValue(metric)
    await visibleButtons(dialog.locator('.trace-actions button'), 2)
    await dialog.locator('.dialog-head button').tap()
  }
  for (const repeat of [false, true]) {
    await method(1).tap()
    if (!repeat) await dialog.locator('select').selectOption('meanWait')
    await expect(dialog.locator('select')).toHaveValue('meanWait')
    await dialog.getByRole('button', { name: 'เปิดในรายงาน' }).tap()
    const heading = page.locator('#report-preview')
    await expect(heading).toBeFocused()
    await expect(heading).toBeInViewport({ ratio: 1 })
    await expect(heading).toContainText('เวลารอเฉลี่ย')
    await expect(page.locator('[data-section="1"] tbody')).toContainText('27')
  }
})

test('Export formats and private AI preview fit narrow portrait and short landscape screens', async ({
  page,
}) => {
  await page.getByTestId('language').tap()
  await page.getByLabel('Scope', { exact: true }).selectOption('detail')
  const dialog = page.getByRole('dialog')
  const preview = dialog.getByLabel('AI preview')
  const sizes =
    page.viewportSize()!.width <= 430
      ? [
          { width: 320, height: 568 },
          { width: 664, height: 390 },
        ]
      : [page.viewportSize()!]
  for (const size of sizes) {
    await page.setViewportSize(size)
    await page.getByTestId('open-export').tap()
    await visibleButtons(dialog.locator('.formats button'), 10)
    await page.getByTestId('export-ai').tap()
    await visibleButtons(dialog.locator('.report-ai-actions button'), 2)
    await expect(preview).toHaveValue(/^# ข้อมูลสำหรับร่างรายงาน/)
    await expect(preview).not.toHaveValue(/โครงการตัวอย่าง/)
    await dialog.getByRole('checkbox').tap()
    await expect(preview).toHaveValue(/โครงการตัวอย่าง/)
    await dialog.getByRole('button', { name: 'Back to formats' }).tap()
    await expect(page.getByTestId('export-ai')).toBeFocused()
    await page.getByTestId('export-ai').tap()
    await expect(dialog.getByRole('checkbox')).toBeChecked()
    await expect(preview).not.toHaveValue(/โครงการตัวอย่าง/)
    // Exercise the error path without reading or writing the system clipboard.
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
    )
    await dialog.getByRole('button', { name: 'Copy', exact: true }).tap()
    await expect(dialog.getByRole('alert')).toContainText('Clipboard blocked')
    await visibleButtons(dialog.locator('.report-ai-actions button'), 2)
    const saved = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Markdown', exact: true }).tap()
    const file = await saved
    expect(await readFile(await file.path(), 'utf8')).toBe(await preview.inputValue())
    await dialog.locator('.dialog-head button').tap()
    await expect(dialog).not.toBeVisible()
  }
})
