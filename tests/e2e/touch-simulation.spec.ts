import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true })

// A locator tap may retry at another point. Users expect the visible centre to work.
async function tapTab(page: Page, tab: Locator) {
  const box = (await tab.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(tab).toHaveAttribute('aria-pressed', 'true', { timeout: 2000 })
}

async function checkLabels(tabs: Locator, count: number) {
  await expect(tabs.locator('button')).toHaveCount(count)
  await tabs.scrollIntoViewIfNeeded()
  const clipped = await tabs.locator('button').evaluateAll((buttons) =>
    buttons
      .filter((el) => {
        const box = el.getBoundingClientRect()
        return box.left < 0 || box.right > innerWidth || el.scrollWidth > el.clientWidth + 1
      })
      .map((el) => el.textContent),
  )
  expect(clipped).toEqual([])
}

async function checkUnit(unit: Locator, selected: string) {
  await unit.tap()
  await unit.selectOption(selected)
  const space = await unit.evaluate((el: HTMLSelectElement) => {
    const style = getComputedStyle(el)
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
    const text = ctx.measureText(el.selectedOptions[0].text).width
    return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - text
  })
  expect(space, 'The complete unit and native dropdown arrow must fit').toBeGreaterThanOrEqual(18)
}

for (const en of [false, true]) {
  test(`Touch opens the intended simulation table and settings panel in ${en ? 'English' : 'Thai'}`, async ({
    page,
  }) => {
    const { width, height } = page.viewportSize()!
    const widths = width <= 430 ? [320, 360, 375, 390, 412, 430] : [width]
    await page.goto('./')
    await page.getByTestId('try-example').tap()
    await expect(page.getByTestId('metric-peakM')).toBeVisible()
    if (en) await page.getByTestId('language').tap()
    await page
      .getByText(en ? 'Events, data tables and calculations' : 'ตรวจสอบเหตุการณ์ ตาราง และวิธีคำนวณ', {
        exact: true,
      })
      .tap()
    await page.evaluate(() => document.fonts.ready)
    const ledger = page.locator('.ledger')
    const tables = ledger.locator('.tabs')
    for (const w of widths) {
      await page.setViewportSize({ width: w, height })
      await checkLabels(tables, 10)
      for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
        await tapTab(page, tables.locator('button').nth(i))
        if (i === 8) await expect(ledger.locator('thead th').nth(1)).toHaveText('Seed')
        if (i === 9) {
          const headers = ledger.locator('thead th')
          await expect(headers.first()).toHaveText(en ? 'Start' : 'เริ่ม')
          await expect(headers.last()).toHaveText(en ? 'Exceed (s)' : 'เวลาล้น (วิ.)')
          const cells = ledger.locator('tbody tr').first().locator('td')
          await expect(cells).toHaveCount(await headers.count())
          await expect(cells.last().getByRole('button')).toHaveText('224')
        }
      }
    }

    if (!(await page.locator('.setup').isVisible())) await page.locator('.mobile-toggle').tap()
    await page.locator('.setup .subhead button').first().tap()
    const dialog = page.getByRole('dialog')
    const panels = dialog.locator('.tabs')
    const service = dialog.locator('.service-entry')
    for (const w of widths) {
      await page.setViewportSize({ width: w, height })
      await checkLabels(panels, 5)
      for (const i of [1, 2, 3, 4, 0]) await tapTab(page, panels.locator('button').nth(i))
      await checkUnit(service.locator('select'), 'hourly')
      await expect(service.locator('input')).toHaveValue('450')
      await checkUnit(service.locator('select'), 'seconds')
      await expect(service.locator('input')).toHaveValue('8')
    }
  })
}
