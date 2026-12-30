import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

async function checkLayout(page: Page, screen: string, audit = false) {
  await page.evaluate(() => document.fonts.ready)
  expect
    .soft(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      screen + ' horizontal overflow',
    )
    .toBeLessThanOrEqual(1)
  if (!audit) return
  const width = page.viewportSize()?.width
  if (width === 390 || width === 1440) {
    await page.mouse.move(0, 0)
    await page.screenshot({
      path: 'output/playwright/guided-' + screen.replaceAll(' ', '-') + '-' + width + '.png',
      fullPage: true,
      animations: 'disabled',
    })
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect
    .soft(
      violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)]),
      screen + ' accessibility',
    )
    .toEqual([])
}

for (const en of [false, true]) {
  test(
    'Guided entry keeps the baseline and saves a trial across reloads · ' + (en ? 'EN' : 'TH'),
    async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      const t = (th: string, eng: string) => (en ? eng : th)
      const next = page.getByTestId('guided-next')
      const capacityReview = page
        .locator('.guided-entry form')
        .getByRole('button', { name: en ? /Capacity and space.*450/ : /ช่องและพื้นที่.*450/ })
      const unit = page.getByRole('combobox', { name: t('หน่วยอัตราระบายต่อช่อง', 'Service unit per lane') })
      const hourly = page.getByRole('spinbutton', { name: t('อัตราระบายต่อช่อง', 'Service rate per lane') })
      const chart = page.getByTestId('trial-comparison')
      const scenario = page.getByTestId('scenario')
      const options = scenario.locator('option')
      const metric = (id: string) => page.getByTestId('metric-' + id).locator('strong')
      const peak = metric('peakM')
      const reset = page.getByRole('button', { name: t('กลับไปค่าเดิม', 'Back to baseline') })
      const grouped = chart.getByRole('button', { name: en ? /Groups.*450/ : /เป็นกลุ่ม.*450/ })
      const even = chart.getByRole('button', { name: en ? /Even.*450/ : /สม่ำเสมอ.*450/ })
      const audit = !en
      await page.goto('./')
      if (en) await page.getByTestId('language').click()
      await page.getByTestId('new-project').click()
      await expect(page.getByLabel(t('เวลาเริ่ม', 'Start time'))).toHaveValue('07:00')
      await checkLayout(page, 'Gate and time', audit)
      await next.click()
      const count = page.getByRole('textbox', {
        name: t('จำนวนรถทั้งหมดใน 60 นาที', 'Total vehicles in 60 min'),
      })
      await expect(count).toHaveValue('')
      await next.click()
      await expect(count).toBeFocused()
      await expect(count).toHaveAttribute('aria-invalid', 'true')
      await count.fill('300')
      await checkLayout(page, 'Total count', audit)
      await next.click()
      await page.getByRole('radio', { name: en ? /Not sure/ : /ยังไม่แน่ใจ/ }).check()
      await checkLayout(page, 'Unsure arrival pattern', audit)
      await next.click()

      // The rate applies to a single lane, independently of total demand.
      await expect(unit).toHaveValue('seconds')
      await unit.selectOption('hourly')
      await hourly.fill('0')
      await next.click()
      await expect(hourly).toHaveAttribute('aria-invalid', 'true')
      await hourly.fill('450')
      await unit.selectOption('seconds')
      await expect(
        page.getByRole('spinbutton', { name: t('เวลาผ่านต่อคัน', 'Service time per vehicle') }),
      ).toHaveValue('8')
      await unit.selectOption('hourly')
      await expect(hourly).toHaveValue('450')
      await page.getByLabel(t('ระยะที่รถรอได้ต่อช่อง', 'Queue space per lane')).fill('30')
      await checkLayout(page, 'Lanes and capacity', audit)
      await next.click()
      await expect(
        page.getByRole('heading', { name: t('ตรวจข้อมูลก่อนดูผล', 'Review before running') }),
      ).toBeVisible()
      await expect(capacityReview).toBeVisible()
      await checkLayout(page, 'Review', audit)
      await next.click()

      await expect(peak).toHaveText('48')
      await expect(metric('arrivals')).toHaveText('300')
      await expect(metric('meanWait')).toHaveText('27')
      await expect(metric('exceedMinutes')).toHaveText('14')
      await expect(grouped).toHaveAttribute('aria-pressed', 'true')
      await expect(grouped).toContainText(en ? /48 m/ : /48 ม\./)
      await expect(even).toContainText(en ? /6 m/ : /6 ม\./)
      await expect(options).toHaveCount(1)
      const baseId = await scenario.inputValue()
      await expect(chart.getByRole('button')).toHaveCount(3)
      const random = chart.getByRole('button').nth(2)
      await expect(random).toContainText(/P50\s+42.*P95\s+60/)
      await checkLayout(page, 'Three arrival patterns', audit)
      await random.click()
      const summary = page.getByTestId('run-summary')
      await expect(summary).toContainText('100')
      await expect(metric('arrivals')).toHaveText('300')
      const replay = page.getByLabel(t('เลือกรอบจำลอง', 'Replication'), { exact: true })
      await replay.selectOption('3')
      await expect(replay).toHaveValue('3')
      await expect(random).toHaveAttribute('aria-pressed', 'true')
      await expect(scenario).toHaveValue(baseId)
      await checkLayout(page, 'Random arrivals', audit)
      await even.click()
      await expect(peak).toHaveText('6')
      await expect(metric('exceedMinutes')).toHaveText('0')
      // Changing the rate or switching languages must keep the chosen arrival assumption.
      await hourly.fill('477')
      await page.getByTestId('trial-run').click()
      const evenTrial = chart.getByRole('button', { name: en ? /Even.*477/ : /สม่ำเสมอ.*477/ })
      await expect(evenTrial).toHaveAttribute('aria-pressed', 'true')
      await expect(hourly).toHaveValue('477')
      await expect(peak).toHaveText('6')
      await page.getByTestId('language').click()
      await expect(peak).toHaveText('6')
      await page.getByTestId('language').click()
      await expect(evenTrial).toHaveAttribute('aria-pressed', 'true')
      await reset.click()
      await expect(peak).toHaveText('48')

      // Run a 3 s/vehicle alternative. The preview must not overwrite the project.
      await expect(unit).toHaveValue('hourly')
      await unit.selectOption('seconds')
      await page.getByRole('spinbutton', { name: t('เวลาที่อยากลอง', 'Trial service time') }).fill('3')
      await unit.selectOption('hourly')
      await expect(hourly).toHaveValue('1200')
      await page.getByTestId('trial-run').click()
      await expect(chart.getByRole('button')).toHaveCount(6)
      await expect(peak).toHaveText('24')
      await expect(metric('exceedMinutes')).toHaveText('0')
      await expect(options).toHaveCount(1)
      await expect(scenario).toHaveValue(baseId)
      await expect(page.getByTestId('save')).toBeDisabled()
      await expect(page.getByTestId('edit-guided')).toBeDisabled()
      await checkLayout(page, 'Trial preview', audit)
      await page.getByTestId('nav-report').click()
      await expect(page.locator('.sheet').first()).toContainText(
        t('ระยะครอบครองสูงสุด 24 เมตร', 'Peak occupied length 24 m'),
      )
      await expect(page.locator('.sheet').first()).toContainText(
        t('1,200 คัน/ชั่วโมงต่อช่อง', '1,200 veh/h per lane'),
      )
      await page.getByTestId('nav-des').click()
      await expect(peak).toHaveText('24')
      await expect(hourly).toHaveValue('1200')
      await page.getByRole('button', { name: t('เก็บเป็นทางเลือก', 'Save as alternative') }).click()
      await expect(options).toHaveCount(2)
      await expect(scenario).not.toHaveValue(baseId)
      const alternativeId = await scenario.inputValue()
      await expect(peak).toHaveText('24')
      await page.getByTestId('save').click()
      await expect(page.getByText(t('บันทึกในเครื่องแล้ว', 'Saved locally'), { exact: true })).toBeVisible()

      await page.reload()
      await expect(options).toHaveCount(2)
      await expect(scenario).toHaveValue(alternativeId)
      await expect(peak).toHaveText('24')
      await expect(unit).toHaveValue('hourly')
      await scenario.selectOption(baseId)
      await expect(peak).toHaveText('48')
      await expect(metric('exceedMinutes')).toHaveText('14')
      await expect(grouped).toHaveAttribute('aria-pressed', 'true')
      await expect(even).toBeVisible()
      await page.getByTestId('edit-guided').click()
      await capacityReview.click()
      await expect(unit).toHaveValue('hourly')
      await expect(hourly).toHaveValue('450')
      expect(errors).toEqual([])
    },
  )
}

async function tryExampleWithDraft(page: Page) {
  const next = page.getByTestId('guided-next')
  const count = page.getByRole('textbox', { name: 'จำนวนรถทั้งหมดใน 60 นาที' })
  await page.goto('./')
  await page.getByTestId('new-project').click()
  await next.click()
  await count.fill('187')
  await page.getByRole('button', { name: 'ลองตัวอย่าง', exact: true }).click()
  for (let i = 0; i < 5; i++) await next.click()
  await expect(page.getByTestId('metric-arrivals')).toContainText('300')
  await expect(page.getByTestId('demo-notice')).toContainText('กลับไปข้อมูลของฉัน')
  return count
}

test('a held draft survives opening another project, cancelling its form and reloading', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await page.getByTestId('new-project').click()
  await page.getByRole('button', { name: 'Manual project setup' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Field survey')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Field survey' })).toBeVisible()
  await page.getByTestId('language').click()

  const count = await tryExampleWithDraft(page)
  const projects = page.getByTestId('projects')
  await projects.click()
  await dialog.getByRole('button', { name: /^Field survey ·/ }).click()
  await page.getByRole('button', { name: 'กรอกทีละขั้น', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Field survey' })).toBeVisible()
  await page.reload()
  await projects.click()
  await dialog.getByRole('button', { name: 'กลับไปข้อมูลของฉัน', exact: true }).click()
  await expect(count).toHaveValue('187')
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'ทิ้งร่าง' }).click()
  await projects.click()
  await dialog.getByRole('button', { name: 'โครงการใหม่', exact: true }).click()
  await page.getByTestId('guided-next').click()
  await expect(count).toHaveValue('')
})

test('nested examples return to the original draft step and its latest inputs', async ({ page }) => {
  const count = await tryExampleWithDraft(page)
  await page.getByTestId('projects').click()
  await page.getByRole('dialog').getByRole('button', { name: 'เปิดตัวอย่างหน้าไม้กั้น' }).click()
  await expect(page.getByTestId('metric-peakM')).toBeVisible()
  if (!(await page.locator('.setup').isVisible())) await page.locator('.mobile-toggle').click()
  await page.getByRole('button', { name: 'ลองกรอกตัวอย่างทีละขั้น' }).click()
  await page.getByRole('button', { name: 'กรอกเอง' }).click()
  await expect(count).toHaveValue('187')
  await count.fill('245')
  await page.getByRole('button', { name: 'ลองตัวอย่าง', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(count).toHaveValue('245')
})

test('Example stays separate from a draft, zero needs confirmation, and per-lane units survive detailed edits', async ({
  page,
}) => {
  const next = page.getByTestId('guided-next')
  const count = page.getByRole('textbox', { name: 'จำนวนรถทั้งหมดใน 60 นาที' })
  await page.goto('./')
  await page.getByTestId('new-project').click()
  await next.click()
  await count.fill('187')
  await page.getByRole('button', { name: 'ลองตัวอย่าง', exact: true }).click()
  await next.click()
  await expect(count).toHaveValue('300')
  await page.getByTestId('language').click()
  await page.reload()
  await expect(page.getByTestId('guided-next')).toBeVisible()
  await page.getByTestId('language').click()
  for (let i = 0; i < 4; i++) await next.click()
  await expect(page.getByTestId('metric-arrivals')).toContainText('300')
  await page.reload()
  await expect(page.getByTestId('metric-arrivals')).toContainText('300')
  await page.getByTestId('edit-guided').click()
  await next.click()
  await expect(page.getByTestId('metric-arrivals')).toContainText('300')
  await expect(page.getByTestId('demo-notice')).toContainText('บันทึกแยก')
  await page.getByTestId('projects').click()
  await expect(page.getByRole('dialog')).not.toContainText('โครงการในเครื่อง')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'กลับไปข้อมูลของฉัน' }).click()
  await expect(count).toHaveValue('187')
  await count.fill('0')
  await next.click()
  const zero = page.getByRole('checkbox', { name: 'ยืนยันว่าไม่มีรถมาเพิ่มในช่วงนี้' })
  await expect(zero).toHaveAttribute('aria-invalid', 'true')
  await zero.check()
  await next.click()
  const unit = page.getByRole('combobox', { name: 'หน่วยอัตราระบายต่อช่อง' })
  const rate = page.getByRole('spinbutton', { name: 'อัตราระบายต่อช่อง' })
  await unit.selectOption('hourly')
  await rate.fill('477')
  await page.getByLabel('ระยะที่รถรอได้ต่อช่อง').fill('30')
  await next.click()
  await next.click()
  await expect(page.getByRole('heading', { name: 'ยังประเมินพื้นที่ไม่ได้' })).toBeVisible()
  await expect(page.getByTestId('demo-notice')).toHaveCount(0)
  await page.getByRole('button', { name: 'ตั้งค่าแบบละเอียด' }).click()
  await expect(rate).toHaveValue('477')
  await rate.clear()
  await expect(page.getByTestId('run')).toBeDisabled()
  await rate.fill('450')
  await unit.selectOption('seconds')
  await expect(page.getByRole('spinbutton', { name: 'เวลาบริการคงที่' })).toHaveValue('8')
  await page.getByRole('button', { name: 'กลับไปแบบทีละขั้น' }).click()
  await expect(page.getByRole('heading', { name: 'ตรวจข้อมูลก่อนดูผล' })).toBeVisible()
  await expect(page.locator('.guided-entry form')).toContainText('450')
})
