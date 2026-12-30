import { expect, test, type Page } from '@playwright/test'
import type { Project } from '../../src/domain'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const next = (page: Page) => page.getByTestId('guided-next').click()
const count = (page: Page) => page.getByRole('textbox', { name: /จำนวนรถทั้งหมด/ })

// Check the committed data, independently of the input state in either tab.
async function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ all: Project[]; last: string | undefined }>((resolve, reject) => {
        const request = indexedDB.open('qa2.projects')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['projects', 'prefs'])
          const projects = tx.objectStore('projects').getAll()
          const last = tx.objectStore('prefs').get('last')
          tx.oncomplete = () => resolve({ all: projects.result, last: last.result })
          tx.onabort = () => reject(tx.error)
          db.close()
        }
      }),
  )
}

async function saveName(page: Page, name: string) {
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
}

async function secondTab(page: Page) {
  const other = await page.context().newPage()
  await other.goto('./')
  await other.getByTestId('resume-project').click()
  await expect(other.getByTestId('save')).toBeVisible()
  return other
}

test('two edits based on the same revision keep the first save and allow an independent copy', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await page.getByTestId('new-project').click()
  await button(page, 'Manual project setup').click()
  await saveName(page, 'Entrance')
  await expect.poll(async () => (await stored(page)).all.length).toBe(1)
  const other = await secondTab(page)
  await button(page, 'New scenario').click()
  await saveName(page, 'Morning')
  await expect.poll(async () => (await stored(page)).all[0].revision).toBe(2)
  const first = await stored(page)
  await button(other, 'New scenario').click()
  await saveName(other, 'Evening')
  await expect(other.getByRole('dialog', { name: 'Project changed in another tab' })).toBeVisible()
  expect(await stored(page)).toEqual(first)
  await other.keyboard.press('Escape')
  await expect(other.getByRole('alert')).toContainText('Unsaved changes')
  await other.getByTestId('save').click()
  await button(other, 'Save as copy').click()
  await expect.poll(async () => (await stored(page)).all.length).toBe(2)
  const { all, last } = await stored(page)
  expect(all.find((p) => p.projectId === first.last)).toEqual(first.all[0])
  expect(last).not.toBe(first.last)
  expect(all.find((p) => p.projectId === last)?.scenarios.map((s) => s.name)).toEqual(['Evening'])
  await other.reload()
  await expect(other.getByTestId('scenario').locator('option')).toHaveText(['Evening'])
})

test('a guided draft survives reload if another tab changed its project, and submits separately', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('language').click()
  await page.getByTestId('new-project').click()
  await button(page, 'Manual project setup').click()
  await saveName(page, 'Original')
  await expect.poll(async () => (await stored(page)).all.length).toBe(1)
  const other = await secondTab(page)
  await button(other, 'Guided entry').click()
  await next(other)
  const vehicles = other.getByRole('textbox', { name: /Total vehicles/ })
  await vehicles.fill('318')
  await button(page, 'New scenario').click()
  await saveName(page, 'Other work')
  await expect.poll(async () => (await stored(page)).all[0].revision).toBe(2)
  const first = await stored(page)
  await other.reload()
  await expect(vehicles).toHaveValue('318')
  await expect(other.getByRole('alert')).toContainText('separate project')
  await next(other)
  await other.getByRole('radio', { name: /Evenly spaced/ }).check()
  await next(other)
  await other.getByLabel('Service time per vehicle').fill('8')
  await other.getByLabel('Queue space per lane').fill('30')
  await next(other)
  await next(other)
  await expect(other.getByTestId('metric-arrivals')).toContainText('318')
  const committed = await stored(other)
  expect(committed.all).toHaveLength(2)
  expect(committed.all.find((p) => p.projectId === first.last)).toEqual(first.all[0])
  expect(committed.last).not.toBe(first.last)
})

test('stale selection is local, manual save detects conflicts and reload reads the latest revision', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  const other = await secondTab(page)
  if (page.viewportSize()!.width < 980) await button(page, 'ตั้งค่าการจำลอง').click()
  const group = page.getByLabel('จำนวนรถต่อกลุ่ม', { exact: true })
  await group.fill('8')
  await expect.poll(async () => (await stored(page)).all[0].scenarios[0].des.arrival.group).toBe(8)
  const first = await stored(page)
  await other.getByTestId('scenario').selectOption({ index: 1 })
  await expect(other.getByTestId('metric-peakM')).toContainText('42')
  expect(await stored(page)).toEqual(first)
  await other.getByTestId('save').click()
  await expect(other.getByRole('dialog', { name: 'โครงการถูกแก้ไขในอีกแท็บ' })).toBeVisible()
  await group.fill('7')
  await expect.poll(async () => (await stored(page)).all[0].scenarios[0].des.arrival.group).toBe(7)
  await button(other, 'โหลดข้อมูลล่าสุด').click()
  await expect(other.getByRole('dialog')).toHaveCount(0)
  await expect(other.getByLabel('จำนวนรถต่อกลุ่ม', { exact: true })).toHaveValue('7')
  await other.getByTestId('save').click()
  await expect(other.getByRole('status')).toContainText('บันทึกในเครื่องแล้ว')
})

test('switching scenarios and refreshing keep the selection in this tab without rewriting the project', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  const first = await stored(page)
  const select = page.getByTestId('scenario')
  await select.selectOption({ index: 2 })
  await expect(page.getByTestId('metric-peakM')).toContainText('36')
  await page.reload()
  await expect(select).toHaveValue(first.all[0].scenarios[2].id)
  expect(await stored(page)).toEqual(first)
})

test('competing autosaves have one winner, and quick edits within that tab keep saving', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(page.getByTestId('metric-peakM')).toContainText('48')
  const other = await secondTab(page)
  const tabs = [page, other]
  const groups = tabs.map((tab) => tab.getByLabel('จำนวนรถต่อกลุ่ม', { exact: true }))
  if (page.viewportSize()!.width < 980) for (const tab of tabs) await button(tab, 'ตั้งค่าการจำลอง').click()
  await Promise.all([groups[0].fill('7'), groups[1].fill('8')])
  const winner = async () => (await stored(page)).all[0].scenarios[0].des.arrival.group
  await expect.poll(winner).not.toBe(10)
  const i = (await winner()) === 7 ? 0 : 1
  await expect(tabs[1 - i].getByRole('dialog')).toContainText('โครงการถูกแก้ไขในอีกแท็บ')
  await expect(tabs[i].getByRole('dialog')).toHaveCount(0)
  await groups[i].clear()
  await groups[i].fill('6')
  await groups[i].fill('9')
  await tabs[i].getByTestId('save').click()
  await expect(tabs[i].getByRole('status')).toContainText('บันทึกในเครื่องแล้ว')
  expect(await winner()).toBe(9)
  expect((await stored(page)).all).toHaveLength(1)
})

test('Escape, close and Cancel protect a changed draft until explicit discard', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('new-project').click()
  await next(page)
  await count(page).fill('300')
  await page.keyboard.press('Escape')
  const dialog = page.getByRole('dialog', { name: 'ทิ้งร่างที่กรอกไว้ไหม' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(count(page)).toHaveValue('300')
  await button(page, 'ยกเลิก').click()
  await button(page, 'กรอกต่อ').click()
  await expect(count(page)).toHaveValue('300')
  await button(page, 'ย้อนกลับ').click()
  await button(page, 'ยกเลิก').click()
  await button(page, 'ทิ้งร่าง').click()
  await expect(page.getByTestId('welcome')).toBeVisible()
  await page.reload()
  await page.getByTestId('new-project').click()
  await next(page)
  await expect(count(page)).toHaveValue('')
  expect((await stored(page)).all).toHaveLength(0)
})

test('browser Back and Forward preserve the draft across reload and skip unused steps', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('new-project').click()
  await page.getByLabel('ชื่อจุดที่ตรวจ').fill('Gate B')
  await next(page)
  await count(page).fill('300')
  await page.goBack()
  await expect(page.getByLabel('ชื่อจุดที่ตรวจ')).toHaveValue('Gate B')
  await page.goForward()
  await expect(count(page)).toHaveValue('300')
  await page.getByRole('radio', { name: 'เวลารายคัน' }).check()
  const times = page.locator('.guided-entry textarea')
  await times.fill('07:00:05\n07:01:07')
  await next(page)
  await expect(page.getByLabel('เวลาผ่านต่อคัน')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('เวลาผ่านต่อคัน')).toBeVisible()
  await page.goBack()
  await expect(times).toHaveValue('07:00:05\n07:01:07')
  await page.goBack()
  await expect(page.getByLabel('ชื่อจุดที่ตรวจ')).toHaveValue('Gate B')
  await page.goBack()
  await button(page, 'กรอกต่อ').click()
  await next(page)
  await expect(times).toHaveValue('07:00:05\n07:01:07')
  await page.goBack()
  await page.goBack()
  await button(page, 'ทิ้งร่าง').click()
  await expect(page.getByTestId('welcome')).toBeVisible()
})
