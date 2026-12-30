import { test, expect, type Locator, type Page } from '@playwright/test'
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
const activate = (target: Locator) => (test.info().project.use.hasTouch ? target.tap() : target.click())
async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const width = page.viewportSize()!.width
  if ([360, 390, 1440].includes(width))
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

async function baseline(page: Page, unsure = false) {
  await page.getByTestId('new-project').click()
  await next(page)
  await page.getByRole('textbox', { name: /จำนวนรถทั้งหมด|Total vehicles/ }).fill('300')
  await next(page)
  await page.getByRole('radio', { name: unsure ? /ยังไม่แน่ใจ|Not sure/ : /มาเป็นกลุ่ม|In groups/ }).check()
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

test('Both languages show all three launch actions above the fold including on short phones', async ({
  page,
}) => {
  const viewport = page.viewportSize()!
  const sizes =
    viewport.width <= 440
      ? [
          [320, 568],
          [360, 640],
          [390, 664],
        ]
      : [[viewport.width, viewport.height]]
  for (const en of [false, true]) {
    if (en) await activate(page.getByTestId('language'))
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      for (const key of ['new-project', 'projects', 'try-example']) {
        await expect(page.getByTestId(key), key + ' at width ' + width).toBeInViewport({ ratio: 1 })
      }
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      if (width === viewport.width) await capture(page, en ? 'welcome-en' : 'welcome-th')
    }
  }
  await activate(page.getByTestId('try-example'))
  await expect(m(page, 'peakM')).toHaveText('48')
})

test('Step shortcuts stay reachable, skip unused steps, and revalidate changes on a forward jump', async ({
  page,
}) => {
  await activate(page.getByTestId('new-project'))
  const steps = page.getByRole('navigation', { name: 'ขั้นตอนกรอกข้อมูล' }).getByRole('button')
  await expect(steps).toHaveCount(5)
  for (const step of await steps.all()) {
    await expect(step).toBeInViewport({ ratio: 1 })
    const box = await step.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
  await expect(steps.nth(1)).toBeDisabled()
  await next(page)
  const count = page.getByRole('textbox', { name: /จำนวนรถทั้งหมด/ })
  await count.fill('1')
  await expect(steps).toHaveCount(4)
  await next(page)
  await expect(steps.nth(2)).toHaveAttribute('aria-current', 'step')
  await capture(page, 'shortcuts-four')
  await activate(steps.first())
  await expect(page.getByLabel('เวลาเริ่ม')).toHaveValue('07:00')
  await activate(steps.nth(1))
  await expect(count).toHaveValue('1')
  await count.fill('300')
  await expect(steps).toHaveCount(5)
  await activate(steps.nth(3))
  await expect(steps.nth(2)).toHaveAttribute('aria-current', 'step')
  await expect(page.getByRole('alert')).toContainText('เลือกจังหวะ')
  await page.getByRole('radio', { name: /ยังไม่แน่ใจ/ }).check()
  await activate(steps.nth(3))
  await expect(units(page)).toHaveValue('seconds')
})

test('a random service trial can be replayed, reported and saved as a separate guided alternative', async ({
  page,
}) => {
  await page.getByTestId('language').click()
  await baseline(page, true)
  const chart = page.getByTestId('trial-comparison')
  await chart.getByRole('button', { name: /Random arrivals.*450/ }).click()
  await rate(page).fill('600')
  await page.getByTestId('trial-run').click()
  const trial = chart.getByRole('button', { name: /Random arrivals.*600/ })
  await expect(trial).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Replication', { exact: true }).selectOption('4')
  await expect(page.getByLabel('Replication', { exact: true })).toHaveValue('4')
  await page.getByTestId('nav-report').click()
  const cover = page.locator('.sheet').first()
  await expect(cover).toContainText('replication 4 / 100')
  await expect(cover).toContainText('P50')
  await expect(cover).toContainText('P95')
  await expect(cover).toContainText('600 veh/h per lane')
  await page.getByTestId('nav-des').click()
  await button(page, 'Save as alternative').click()
  await expect(page.getByTestId('run-summary')).toBeVisible()
  const saved = await backup(page)
  expect(saved.scenarios).toHaveLength(2)
  expect(saved.scenarios[0].guide?.mode).toBe('group')
  expect(saved.scenarios[1]).toMatchObject({
    id: saved.activeId,
    guide: { mode: 'fixed', unsure: true },
    des: { replications: 100, arrival: { kind: 'fixed', count: 300 }, service: { mean: 6 } },
  })
  await page.reload()
  await expect(trial).toHaveAttribute('aria-pressed', 'true')
  await expect(chart.getByRole('button')).toHaveCount(3)
  await expect(m(page, 'arrivals')).toHaveText('300')
})

test('Editing a guided period keeps all vehicles, all three patterns and the wizard after reload', async ({
  page,
}) => {
  await baseline(page, true)
  const id = await page.getByTestId('scenario').inputValue()
  await activate(page.locator('.period'))
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel('ระยะเวลาวัด')
  const apply = dialog.getByRole('button', { name: 'บันทึกข้อมูล' })
  await input.fill('1801')
  await expect(apply).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText('นาทีเต็ม')
  await input.fill('1800')
  const preview = page.getByTestId('period-preview')
  await expect(preview).toContainText('07:00–07:30')
  await expect(preview).toContainText('300 คัน')
  await expect(dialog.getByLabel('แหล่งที่มา / ฉบับ')).toHaveValue(/ทุก 60 วินาที/)
  await preview.scrollIntoViewIfNeeded()
  await capture(page, 'period-preview')
  await activate(apply)
  await expect(m(page, 'peakM')).toHaveText('486')
  await expect(m(page, 'arrivals')).toHaveText('300')
  await activate(page.getByTestId('save'))
  await expect(page.getByRole('status').filter({ hasText: 'บันทึกในเครื่องแล้ว' })).toBeVisible()
  await page.reload()
  await expect(m(page, 'arrivals')).toHaveText('300')
  await expect(m(page, 'peakM')).toHaveText('486')
  await expect(page.getByTestId('scenario')).toHaveValue(id)
  const chart = page.getByTestId('trial-comparison')
  const options = chart.getByRole('button')
  await expect(options).toHaveCount(3)
  await capture(page, 'period-restored')
  const even = chart.getByRole('button', { name: /สม่ำเสมอ.*450/ })
  const grouped = chart.getByRole('button', { name: /เป็นกลุ่ม.*450/ })
  await activate(even)
  await expect(even).toHaveAttribute('aria-pressed', 'true')
  await expect(m(page, 'arrivals')).toHaveText('300')
  await activate(grouped)
  await expect(grouped).toHaveAttribute('aria-pressed', 'true')
  await expect(m(page, 'peakM')).toHaveText('486')
  const p = await backup(page)
  expect(p.scenarios[0]).toMatchObject({
    id,
    start: '07:00',
    des: { duration: 1800, arrival: { kind: 'platoon', cycle: 60, spacing: 2, group: 10 } },
    guide: { parts: [[1800, 300]], unsure: true, mode: 'group', unit: 'hourly' },
  })
  await activate(page.getByTestId('edit-guided'))
  const steps = page.locator('.guided-entry .steps button')
  await expect(steps).toHaveCount(5)
  await capture(page, 'period-review')
  await activate(steps.first())
  await expect(page.getByLabel('เวลาสิ้นสุด')).toHaveValue('07:30')
  await activate(steps.last())
  await next(page)
  await expect(m(page, 'peakM')).toHaveText('486')
  expect((await backup(page)).scenarios).toEqual(p.scenarios)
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
  await expect(page.getByRole('alert')).not.toContainText(/schemaVersion|invalid_type|expected/i)
  await expect(page.getByTestId('import-json')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('import-json')).toHaveValue('')
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  const details = page.getByRole('dialog').locator('details')
  await expect(details.locator('code')).toBeHidden()
  await capture(page, 'invalid-json')
  await activate(details.locator('summary'))
  await expect(details.locator('code')).toBeVisible()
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
  await expect(page.getByRole('dialog', { name: 'Discard this draft?' })).toBeVisible()
  await button(page, 'Discard draft').click()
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
  await button(page, 'ทิ้งร่าง').click()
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
