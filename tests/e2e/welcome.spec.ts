import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { writeFile } from 'node:fs/promises'

const credit = 'Orchestrated by KITTIPAT TANGITTINUNT'
const labels = [
  'กรณีฐาน — บริการ 8 วินาที/คัน',
  'ทางเลือกที่ 1 — บริการ 6 วินาที/คัน',
  'ทางเลือกที่ 2 — บริการ 4 วินาที/คัน',
  'ทางเลือกที่ 3 — บริการ 3 วินาที/คัน',
]
const options = (page: Page) => page.getByTestId('scenario').locator('option')
const save = async (page: Page) => {
  await page.getByTestId('save').click()
  await expect(page.getByRole('status')).toContainText('Saved locally')
}

test('Fresh launch is accessible and does not create or calculate a project', async ({ page }) => {
  await page.goto('./')
  const welcome = page.getByTestId('welcome')
  await expect(welcome.getByRole('button')).toHaveText(['เริ่มโครงการใหม่', 'เปิดโครงการเดิม', 'ทดลองใช้งาน'])
  await expect(page.locator('footer')).toHaveText(credit)
  await expect(page.locator('main')).not.toContainText(/G0[3468]/)
  await expect(page.getByTestId('metric-peakM')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  const w = page.viewportSize()!.width
  await page.screenshot({ path: 'output/playwright/Welcome-' + w + '.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  await writeFile('output/playwright/axe-Welcome-' + w + '.json', JSON.stringify(audit.violations, null, 2))
  expect(audit.violations.map((v) => v.id)).toEqual([])
  await page.getByTestId('new-project').click()
  await expect(page.getByTestId('guided-next')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(welcome).toBeVisible()
  const saved = await page.evaluate(
    async () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('qa2.projects')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction(['projects', 'prefs'])
          const n = tx.objectStore('projects').count()
          const last = tx.objectStore('prefs').get('last')
          tx.oncomplete = () => {
            db.close()
            resolve([n.result, last.result ?? null])
          }
          tx.onabort = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      }),
  )
  expect(saved).toEqual([0, null])
})

test('A new empty project and user-defined G08 stay distinct from sample data across reloads', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await expect(page.getByTestId('welcome').getByRole('button')).toHaveText([
    'New project',
    'Open project',
    'Try example',
  ])
  await page.getByTestId('new-project').click()
  await page.getByRole('button', { name: 'Manual project setup' }).click()
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Name')
  const submit = dialog.getByRole('button', { name: 'Save', exact: true })
  await expect(name).toHaveValue('')
  await expect(submit).toBeDisabled()
  await name.fill('Bridge')
  await submit.click()
  await expect(page.locator('main h1')).toHaveText('Bridge')
  await expect(page.locator('footer')).toContainText(credit)
  await save(page)
  await page.reload()
  await expect(page.locator('main h1')).toHaveText('Bridge')
  await page.getByRole('button', { name: 'New scenario' }).click()
  await expect(name).toHaveValue('')
  await name.fill('G08')
  await submit.click()
  await expect(options(page)).toHaveText(['G08'])
  await save(page)
  await page.reload()
  await expect(options(page)).toHaveText(['G08'])
  await expect(page.locator('.crumb')).toContainText('Bridge')
  await expect(page.getByTestId('demo-notice')).toHaveCount(0)
  await expect(page.getByTestId('metric-peakM')).toHaveCount(0)
  await expect(page.locator('footer')).toContainText(credit)
  await page.getByTestId('nav-compare').click()
  await expect(page.getByLabel('Comparison method')).toHaveValue('des')
})

test('Open project from launch, recover from invalid JSON, and restore prior sample files', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('projects').click()
  const input = page.getByTestId('import-json')
  await input.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('JSON')
  await input.setInputFiles('examples/Gates.json')
  await expect(options(page)).toHaveText(labels)
  await expect(page.getByTestId('demo-notice')).toContainText('ใช้สาธิตเท่านั้น')
  await page.getByTestId('language').click()
  await save(page)
  await page.reload()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  await expect(page.getByTestId('demo-notice')).toContainText('Sample data')
  await expect(options(page)).toHaveText([
    'Baseline — 8 s/vehicle',
    'Alternative 1 — 6 s/vehicle',
    'Alternative 2 — 4 s/vehicle',
    'Alternative 3 — 3 s/vehicle',
  ])
})

test('Opt-in example explains inputs, labels reports and leads to a clean new project', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  const banner = page.getByTestId('demo-notice')
  for (const term of ['ข้อมูลตัวอย่าง', '300 คัน', 'ไม้กั้นช่องเดียว', '30 เมตร'])
    await expect(banner).toContainText(term)
  await expect(options(page)).toHaveText(labels)
  await expect(page.locator('footer')).toContainText(credit)
  await page.locator('.period').click()
  await expect(page.getByRole('dialog').getByLabel('ชื่อทางเลือก', { exact: true })).toHaveValue(labels[0])
  await page.keyboard.press('Escape')
  await page.getByTestId('nav-compare').click()
  await expect(page.locator('.barrow > span:first-child')).toHaveText(labels)
  await page.getByTestId('nav-report').click()
  const cover = page.locator('.sheet').first()
  await expect(cover).toContainText(labels[0])
  await expect(cover).toContainText('ข้อมูลตัวอย่าง')
  await banner.getByRole('button').click()
  await page.getByRole('button', { name: 'ตั้งค่าโครงการเอง' }).click()
  await expect(page.getByRole('dialog').getByLabel('ชื่อ', { exact: true })).toHaveValue('')
})

test('Storage restrictions still allow a deliberate demo and JSON access', async ({ page }) => {
  await page.addInitScript(() => {
    const denied = () => {
      throw new DOMException('Storage blocked', 'SecurityError')
    }
    Object.defineProperty(window, 'localStorage', { get: denied })
    Object.defineProperty(window, 'indexedDB', { get: denied })
  })
  await page.goto('./')
  await expect(page.getByRole('alert')).toContainText('JSON')
  await expect(page.getByTestId('resume-project')).toHaveCount(0)
  await page.getByTestId('language').click()
  await page.getByTestId('projects').click()
  await expect(page.getByTestId('import-json')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  await expect(page.getByRole('alert')).toContainText('Back up JSON')
})

test('New visits start at home, and only an explicit resume activates the last saved scenario', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  const scenario = page.getByTestId('scenario')
  await scenario.selectOption({ index: 1 })
  await expect(page.getByTestId('metric-peakM')).toContainText('42')
  const id = await scenario.inputValue()
  await page.getByTestId('save').click()
  await expect(page.getByRole('status')).toContainText('บันทึกในเครื่องแล้ว')
  await page.goto('./')
  const resume = page.getByTestId('resume-project')
  await expect(resume).toHaveAccessibleName('ทำงานต่อจากครั้งก่อน')
  await expect(resume).toHaveAccessibleDescription('โครงการตัวอย่าง')
  await expect(page.locator('nav')).toHaveCount(0)
  await expect(page.getByTestId('metric-peakM')).toHaveCount(0)
  await page.reload()
  await expect(resume).toBeVisible()
  await page.getByTestId('language').click()
  await expect(resume).toHaveAccessibleName('Resume last project')
  if (page.viewportSize()!.width === 390) {
    for (const [width, height] of [
      [320, 568],
      [390, 664],
    ]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      for (const key of ['resume-project', 'new-project', 'projects', 'try-example'])
        await expect(page.getByTestId(key)).toBeInViewport({ ratio: 1 })
    }
  }
  await page.getByTestId('projects').click()
  await expect(page.getByTestId('import-json')).toBeVisible()
  await page.keyboard.press('Escape')
  await resume.click()
  await expect(scenario).toHaveValue(id)
  await expect(page.getByTestId('metric-peakM')).toContainText('42')
})

test('Refreshing each menu stays on the same project, independently of another tab', async ({
  page,
  context,
}) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toBeVisible()
  await save(page)
  const id = await page.getByTestId('scenario').inputValue()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.getByTestId('resume-project')).toBeVisible()
  await other.getByTestId('new-project').click()
  await other.getByRole('button', { name: 'Manual project setup' }).click()
  await other.getByRole('dialog').getByLabel('Name').fill('Second project')
  await other.getByRole('button', { name: 'Save', exact: true }).click()
  await save(other)
  for (const [menu, selector] of [
    ['des', '[data-testid="metric-peakM"]'],
    ['compare', '.barrow'],
    ['report', '[data-testid="open-export"]'],
    ['quick', '[data-testid="quick-Wq"]'],
  ]) {
    const tab = page.getByTestId('nav-' + menu)
    if (menu !== 'des') await tab.click()
    await expect(page.locator(selector).first()).toBeVisible()
    await page.reload()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(page.locator(selector).first()).toBeVisible()
    await expect(page.getByTestId('scenario')).toHaveValue(id)
    if (menu === 'des') {
      // Refreshing the first tab must not replace the second project's last-save marker.
      const home = await context.newPage()
      await home.goto('./')
      await expect(home.getByTestId('resume-project')).toContainText('Second project', { timeout: 3000 })
      await home.close()
    }
  }
  await other.reload()
  await expect(other.locator('main h1')).toHaveText('Second project')
  await other.close()
})

test('Refreshing a guided draft preserves its step without saving it over an existing project', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toBeVisible()
  await page.getByTestId('save').click()
  await expect(page.getByRole('status')).toContainText('บันทึกในเครื่องแล้ว')
  await page.goto('./')
  await page.getByTestId('new-project').click()
  await page.getByLabel('ชื่อจุดที่ตรวจ').fill('ทางออก B')
  await page.getByTestId('guided-next').click()
  const count = page.getByRole('textbox', { name: /จำนวนรถทั้งหมด/ })
  await count.fill('342')
  await page.reload()
  await expect(count).toHaveValue('342')
  await page.getByRole('button', { name: 'ย้อนกลับ' }).click()
  await expect(page.getByLabel('ชื่อจุดที่ตรวจ')).toHaveValue('ทางออก B')
  await page.getByRole('button', { name: 'ยกเลิก' }).click()
  await page.getByRole('button', { name: 'ทิ้งร่าง', exact: true }).click()
  await page.reload()
  await expect(page.getByTestId('resume-project')).toContainText('โครงการตัวอย่าง')
  await page.getByTestId('resume-project').click()
  await expect(page.getByTestId('metric-arrivals').locator('strong')).toHaveText('300')
})
