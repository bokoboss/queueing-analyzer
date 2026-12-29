import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Project } from '../../src/domain'

const button = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' })
const next = (p: Page) => p.getByTestId('guided-next').click()
const rate = (p: Page) => p.getByRole('spinbutton', { name: /อัตราระบายต่อช่อง|Service rate per lane/ })
const units = (p: Page) => p.getByRole('combobox', { name: /หน่วยอัตราระบายต่อช่อง|Service unit per lane/ })
const m = (p: Page, id: string) => p.getByTestId('metric-' + id).locator('strong')
const projectDialog = (p: Page) => p.getByTestId('projects').click()
const currentName = (p: Page) => p.getByTestId('scenario').locator('option:checked')
async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const width = page.viewportSize()!.width
  if ([390, 1440].includes(width))
    await page.screenshot({
      path: 'output/playwright/review-entry-' + name + '-' + width + '.png',
      fullPage: true,
      animations: 'disabled',
    })
  expect
    .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name + ' viewport')
    .toBeLessThanOrEqual(1)
}
async function backup(page: Page, evidence?: string): Promise<Project> {
  await projectDialog(page)
  const download = page.waitForEvent('download')
  await button(page, /Back up project JSON|สำรองโครงการ JSON/).click()
  const f = await download
  if (evidence) await f.saveAs(evidence)
  const p = JSON.parse(await readFile(await f.path(), 'utf8'))
  await page.keyboard.press('Escape')
  return p
}

async function baseline(page: Page) {
  await page.getByTestId('new-project').click()
  await next(page)
  await page.getByRole('textbox', { name: /จำนวนรถทั้งหมด|Total vehicles/ }).fill('300')
  await next(page)
  await page.getByRole('radio', { name: /มาเป็นกลุ่ม|In groups/ }).check()
  await next(page)
  await units(page).selectOption('hourly')
  await rate(page).fill('450')
  await page.getByLabel(/ระยะที่รถรอได้ต่อช่อง|Queue space per lane/).fill('30')
  await next(page)
  await next(page)
  await expect(m(page, 'peakM')).toHaveText('48')
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('./')
  await expect(page.getByTestId('welcome')).toBeVisible()
})

test('Edited trial labels, JSON, and report identify the same service rate', async ({ page }) => {
  await baseline(page)
  await rate(page).fill('1200')
  await page.getByTestId('trial-run').click()
  await expect(m(page, 'peakM')).toHaveText('24')
  await button(page, 'เก็บเป็นทางเลือก').click()
  await expect(m(page, 'peakM')).toHaveText('24')
  await page.getByTestId('edit-guided').click()
  await page
    .locator('.review')
    .getByRole('button', { name: /ช่องและพื้นที่/ })
    .click()
  await rate(page).fill('600')
  await next(page)
  await next(page)
  await expect(m(page, 'peakM')).toHaveText('42')
  const width = page.viewportSize()!.width
  const prefix = 'output/playwright/review-entry-'
  const p = await backup(page, prefix + 'edited-trial-' + width + '.json')
  expect(p.scenarios.map((s) => s.des.service.mean)).toEqual([8, 6])
  await capture(page, 'edited-trial')
  expect(p.scenarios[1].name).not.toMatch(/1,?200/)
  expect(p.scenarios[1].name).toContain('600')
  await page.getByTestId('nav-report').click()
  await expect(page.locator('.sheet').first()).toContainText('600 คัน/ชั่วโมง')
  await capture(page, 'edited-trial-report')
  await page
    .locator('.sheet')
    .first()
    .screenshot({
      path: prefix + 'report-cover-' + width + '.png',
      animations: 'disabled',
    })
  await expect(currentName(page)).toContainText('600')
  await expect(page.locator('.sheet').first().locator('.spread').first()).not.toContainText('1,200')
  await page.getByTestId('nav-des').click()
  await page.locator('.period').click()
  const metadata = page.getByRole('dialog')
  await metadata.getByLabel('ชื่อทางเลือก', { exact: true }).fill('เปิดทางออกเสริม')
  await metadata.getByRole('button', { name: 'บันทึกข้อมูล' }).click()
  if (await page.getByTestId('run').isVisible()) await page.getByTestId('run').click()
  await page.getByTestId('edit-guided').click()
  await page
    .locator('.review')
    .getByRole('button', { name: /ช่องและพื้นที่/ })
    .click()
  await rate(page).fill('450')
  await next(page)
  await next(page)
  await expect(m(page, 'peakM')).toHaveText('48')
  await expect(currentName(page)).toHaveText('เปิดทางออกเสริม')
})

test('Metadata rejects invalid durations and keeps the last valid result', async ({ page }) => {
  await baseline(page)
  await page.locator('.period').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('ระยะเวลาวัด').fill('0')
  const apply = dialog.getByRole('button', { name: 'บันทึกข้อมูล' })
  await expect(apply).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('ระยะเวลาวัด')
  await apply.scrollIntoViewIfNeeded()
  await capture(page, 'invalid-period')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(m(page, 'peakM')).toHaveText('48')
})

test('A saved observed schedule cannot silently move when the clock changes', async ({ page }) => {
  await page.getByTestId('language').click()
  await page.getByTestId('new-project').click()
  await next(page)
  await page.getByRole('radio', { name: 'Timestamps' }).check()
  await page.getByLabel('One arrival time per row').fill('07:00:05\n07:30:00')
  await next(page)
  await page.getByRole('spinbutton', { name: 'Service time per vehicle' }).fill('8')
  await page.getByLabel('Queue space per lane').fill('30')
  await next(page)
  await next(page)
  await expect(m(page, 'arrivals')).toHaveText('2')
  await page.locator('.period').click()
  const d = page.getByRole('dialog')
  const start = d.getByLabel('Start time')
  await expect(start).toBeDisabled()
  await expect(d.getByLabel('Period', { exact: true })).toBeDisabled()
  await expect(d).toContainText(/Edit inputs/)
  await start.scrollIntoViewIfNeeded()
  await capture(page, 'locked-period')
  await page.keyboard.press('Escape')
  await page.getByTestId('edit-guided').click()
  await page
    .locator('.review')
    .getByRole('button', { name: /Vehicles/ })
    .first()
    .click()
  await capture(page, 'shifted-observations')
  await expect(page.getByLabel('One arrival time per row')).toHaveValue(/07:00:05/)
})

test('Legacy gate example keeps the selected hourly units when comparing a temporary alternative', async ({
  page,
}) => {
  await page.getByTestId('try-example').click()
  await expect(m(page, 'peakM')).toHaveText('48')
  await page.locator('.replay-trial summary').click()
  const trial = page.locator('.replay-trial')
  await trial.getByRole('combobox', { name: 'หน่วยอัตราระบายต่อช่อง' }).selectOption('hourly')
  await trial.getByRole('spinbutton', { name: 'อัตราระบายต่อช่อง' }).fill('1200')
  await page.getByTestId('trial-run').click()
  await expect(m(page, 'peakM')).toHaveText('24')
  const chart = page.getByTestId('trial-comparison')
  await chart.scrollIntoViewIfNeeded()
  await capture(page, 'demo-chart')
  await expect(chart.getByRole('button', { pressed: true })).toContainText(/1,?200/)
  await expect(chart.getByRole('button', { pressed: false })).toContainText('450')
})

test('Project manager maintains independent projects and scenarios through JSON import, reset, cancellation and reload', async ({
  page,
}) => {
  await page.getByTestId('language').click()
  await baseline(page)
  const ask = async (action: string, name: string) => {
    await projectDialog(page)
    const d = page.getByRole('dialog')
    await d.getByRole('button', { name: action, exact: true }).click()
    await d.getByLabel('Name', { exact: true }).fill(name)
    await d.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(d).not.toBeVisible()
  }
  await ask('Rename project', 'Entry A')
  await expect(page.locator('.crumb')).toContainText('Entry A')
  const source = await backup(page)
  await ask('Save as / duplicate project', 'Entry B')
  await ask('Duplicate scenario', 'AM peak')
  await expect(currentName(page)).toHaveText('AM peak')
  await expect(m(page, 'peakM')).toHaveText('48')
  await ask('New scenario', 'PM peak')
  await expect(currentName(page)).toHaveText('PM peak')
  await page.getByTestId('save').click()
  await expect(page.getByRole('status')).toContainText('Saved locally')
  await page.reload()
  await expect(currentName(page)).toHaveText('PM peak')
  const copy = await backup(page)
  expect(copy.projectId).not.toBe(source.projectId)
  expect(copy.scenarios).toHaveLength(3)
  expect(copy.scenarios[1].parentId).toBe(source.activeId)
  await projectDialog(page)
  await capture(page, 'project-manager')
  await page
    .getByTestId('import-json')
    .setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.getByRole('alert')).toContainText('Current project retained')
  await page.keyboard.press('Escape')
  await expect(currentName(page)).toHaveText('PM peak')
  await projectDialog(page)
  page.once('dialog', (d) => d.dismiss())
  await button(page, 'Reset project').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await button(page, 'Reset project').click()
  await expect(page.getByRole('heading', { name: 'Entry B' })).toBeVisible()
  expect((await backup(page)).scenarios).toHaveLength(0)
  await projectDialog(page)
  await button(page, /Entry A · r/).click()
  await expect(m(page, 'peakM')).toHaveText('48')
  expect(await backup(page)).toEqual(source)
  await projectDialog(page)
  await page.getByTestId('import-json').setInputFiles({
    name: 'Entry B.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(copy)),
  })
  await expect(currentName(page)).toHaveText('PM peak')
  const imported = await backup(page)
  expect(imported.projectId).not.toBe(copy.projectId)
  expect(imported.scenarios).toEqual(copy.scenarios)
  await projectDialog(page)
  await button(page, 'Open gate example').click()
  await expect(page.getByTestId('demo-notice')).toBeVisible()
  await projectDialog(page)
  await page.getByRole('dialog').getByRole('button', { name: 'New project', exact: true }).click()
  await page.getByLabel('Gate name').fill('Discarded draft')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('demo-notice')).toBeVisible()
  await expect(page.getByTestId('scenario').locator('option')).toHaveCount(4)
})

test('Overnight interval counts, exit direction and starting queue survive review, abandoned edits and reload', async ({
  page,
}) => {
  await page.getByTestId('new-project').click()
  await page.getByLabel('ชื่อจุดที่ตรวจ').fill('ประตู B')
  await page.getByRole('radio', { name: 'ขาออก' }).check()
  await page.getByLabel('เวลาเริ่ม').fill('2330')
  await page.getByLabel('เวลาสิ้นสุด').fill('23:30')
  await next(page)
  await expect(page.getByLabel('เวลาสิ้นสุด')).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('เวลาสิ้นสุด').fill('0030')
  await expect(page.getByText(/สิ้นสุดวันถัดไป/)).toBeVisible()
  await next(page)
  await page.getByRole('radio', { name: 'ตารางรายช่วง' }).check()
  const table = page.getByLabel('วาง 3 คอลัมน์จาก Excel')
  await button(page, 'ใส่ตัวอย่าง').click()
  await expect(table).toHaveValue(/23:30/)
  await button(page, 'ล้างตัวอย่าง').click()
  await table.fill('23:30,00:00,302\n00:01,00:30,24')
  await next(page)
  await expect(table).toHaveAttribute('aria-invalid', 'true')
  await table.fill('เริ่ม\tสิ้นสุด\tจำนวนรถ\n23:30\t00:00\t302\n00:00\t00:30\t24')
  await next(page)
  await page.getByRole('radio', { name: /มาเป็นกลุ่ม/ }).check()
  const gap = page.getByLabel('รถในกลุ่มมาห่างกัน')
  await gap.fill('10')
  await next(page)
  await expect(gap).toHaveAttribute('aria-invalid', 'true')
  await gap.fill('2')
  await next(page)
  await page.getByRole('radio', { name: '2', exact: true }).check()
  await units(page).selectOption('hourly')
  await rate(page).fill('367')
  await page.getByLabel('ระยะที่รถรอได้ต่อช่อง').fill('30')
  await page.locator('.disclosure summary').click()
  const existing = page.getByLabel('รถที่รออยู่แล้ว รวมทุกช่อง')
  await existing.fill('9700')
  await next(page)
  await expect(existing).toHaveAttribute('aria-invalid', 'true')
  await existing.fill('4')
  await next(page)
  await capture(page, 'overnight-review')
  await button(page, 'ย้อนกลับ').click()
  await expect(rate(page)).toHaveValue('367')
  await units(page).selectOption('seconds')
  await units(page).selectOption('hourly')
  await expect(rate(page)).toHaveValue('367')
  await next(page)
  await next(page)
  await expect(m(page, 'arrivals')).toHaveText('326')
  await expect(page.getByTestId('demo-notice')).toHaveCount(0)
  const saved = await backup(page)
  await page.locator('.period').click()
  const metadata = page.getByRole('dialog')
  await expect(metadata.getByLabel('เริ่มวัดผล')).toBeDisabled()
  await expect(metadata.getByLabel('ระยะเวลาวัด')).toBeDisabled()
  await page.keyboard.press('Escape')
  expect(saved.scenarios[0]).toMatchObject({
    start: '23:30',
    direction: 'out',
    gateId: 'B',
    guide: {
      input: 'table',
      parts: [
        [1800, 302],
        [3600, 24],
      ],
      unit: 'hourly',
    },
    des: { initialQueue: 4, lanes: 2, service: { mean: 3600 / 367 } },
  })
  await page.getByTestId('edit-guided').click()
  await page.locator('.review').getByRole('button', { name: /ยอดรถ/ }).click()
  await expect(table).toHaveValue(/23:30\t00:00\t302/)
  await table.clear()
  await button(page, 'ยกเลิก').click()
  await page.reload()
  await expect(m(page, 'arrivals')).toHaveText('326')
  expect(await backup(page)).toEqual(saved)
})

test('A named project accepts timestamp rows, skips the pattern question and keeps simultaneous arrivals', async ({
  page,
}) => {
  await page.getByTestId('language').click()
  await page.getByTestId('new-project').click()
  await button(page, 'Manual project setup').click()
  const d = page.getByRole('dialog')
  await d.getByLabel('Name').fill('Timestamp project')
  await d.getByRole('button', { name: 'Save', exact: true }).click()
  await button(page, 'Guided entry').click()
  await next(page)
  await page.getByRole('radio', { name: 'Timestamps' }).check()
  const table = page.getByLabel('One arrival time per row')
  await table.fill('07:00:01\n08:00:00')
  await next(page)
  await expect(table).toHaveAttribute('aria-invalid', 'true')
  await table.fill('07:00:01.123\n07:00:01.123\n07:00:18')
  await next(page)
  await page.getByRole('spinbutton', { name: 'Service time per vehicle' }).fill('8')
  await page.getByLabel('Queue space per lane').fill('30')
  await next(page)
  await next(page)
  await expect(m(page, 'arrivals')).toHaveText('3')
  await expect(m(page, 'peakM')).toHaveText('12')
  const saved = await backup(page)
  expect(saved.name).toBe('Timestamp project')
  expect(saved.scenarios[0].des.arrival.times).toEqual([1.123, 1.123, 18])
  expect(saved.scenarios[0].sourceType).toBe('user')
  await page.reload()
  await expect(m(page, 'peakM')).toHaveText('12')
  await page.getByTestId('edit-guided').click()
  await page
    .locator('.review')
    .getByRole('button', { name: /Vehicles/ })
    .first()
    .click()
  await expect(table).toHaveValue('07:00:01.123\n07:00:01.123\n07:00:18')
})
