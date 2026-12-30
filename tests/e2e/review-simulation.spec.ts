import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { AxeBuilder } from '@axe-core/playwright'
const field = (p: Page | Locator, name: string) => p.getByLabel(name, { exact: true })
const btn = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const dlg = (p: Page) => p.getByRole('dialog')
const peak = (p: Page) => p.getByTestId('metric-peakM').locator('strong')
const settings = async (p: Page) => {
  if (!(await p.locator('.setup').isVisible())) await p.locator('.mobile-toggle').click()
}
const advanced = async (p: Page) => {
  await settings(p)
  await p.locator('.subhead button').first().click()
  await expect(dlg(p)).toBeVisible()
  return dlg(p)
}
const shot = async (p: Page, name: string) => {
  const w = p.viewportSize()!.width
  await p.evaluate(() => document.fonts.ready)
  if (w === 390 || w === 1440)
    await p.screenshot({
      path: 'output/playwright/review-simulation-' + name + '-' + w + '.png',
      animations: 'disabled',
    })
  expect
    .soft(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      name + ' document overflow',
    )
    .toBeLessThanOrEqual(1)
  const body = p.locator('.dialog-body')
  if (await body.isVisible())
    expect
      .soft(await body.evaluate((el) => el.scrollWidth - el.clientWidth), name + ' dialog overflow')
      .toBeLessThanOrEqual(1)
  if (w === 1440) {
    const { violations } = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect
      .soft(
        violations.map((x) => [x.id, x.nodes.map((n) => n.target)]),
        name + ' accessibility',
      )
      .toEqual([])
  }
}
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(4200)
  page.on('pageerror', (e) => expect.soft(e.message, 'page crash').toBe(''))
  await page.goto('./')
  await page.getByTestId('try-example').click()
  await expect(peak(page)).toHaveText('48')
  await page.getByTestId('language').click()
})

test('random arrivals default to 100 runs and the overall headline is independent of replay', async ({
  page: p,
}) => {
  await settings(p)
  await field(p.locator('.setup'), 'Arrival process').selectOption('poisson')
  const d = await advanced(p)
  await btn(d, 'Sampling').click()
  await expect(field(d, 'Fixed replications')).toHaveValue('100')
  await btn(d, 'Cancel').click()
  await p.getByTestId('run').click()
  const summary = p.getByTestId('run-summary')
  await expect(summary).toContainText(/100 runs/)
  await expect(summary).toContainText(/P50.*P95.*%/)
  const before = await summary.innerText()
  await field(p, 'Replication').selectOption('2')
  await expect(field(p, 'Replication')).toHaveValue('2')
  expect(await summary.innerText()).toEqual(before)
  await btn(p, 'Sampling settings').click()
  await field(d, 'Fixed replications').fill('1')
  await btn(d, 'Apply settings').click()
  await settings(p)
  await field(p.locator('.setup'), 'Arrival rate').fill('310')
  await p.getByTestId('run').click()
  await expect(summary).toContainText('Preliminary')
  await expect(p.locator('.result-notes')).toContainText('Below specified minimum')
})

test('raw storage edits keep automatic sampling when selecting Poisson later', async ({ page: p }) => {
  const d = await advanced(p)
  await btn(d, 'Raw input').click()
  const raw = field(d, 'DES JSON')
  const value = JSON.parse(await raw.inputValue())
  expect(value.replications).toBe(1)
  await raw.fill(JSON.stringify({ ...value, storage: 32 }))
  await btn(d, 'Apply settings').click()
  await settings(p)
  await field(p.locator('.setup'), 'Arrival process').selectOption('poisson')
  await p.getByTestId('run').click()
  await expect(p.getByTestId('run-summary')).toContainText('100 runs')
})

test('raw arrival edits default to 100 runs and respect an explicit override', async ({ page: p }) => {
  const d = await advanced(p)
  const raw = field(d, 'DES JSON')
  await btn(d, 'Raw input').click()
  const value = JSON.parse(await raw.inputValue())
  value.arrival.kind = 'poisson'
  await raw.fill(JSON.stringify(value))
  await btn(d, 'Sampling').click()
  await expect(field(d, 'Fixed replications')).toHaveValue('100')
  await btn(d, 'Raw input').click()
  await raw.fill(JSON.stringify({ ...value, replications: 7 }))
  await btn(d, 'Sampling').click()
  await expect(field(d, 'Fixed replications')).toHaveValue('7')
  await btn(d, 'Apply settings').click()
  await p.getByTestId('run').click()
  await expect(p.getByTestId('run-summary')).toContainText('7 runs')
})

test('Raw input preserves a valid edit when reviewing other tabs', async ({ page: p }) => {
  const d = await advanced(p)
  await btn(d, 'Raw input').click()
  const raw = field(d, 'DES JSON')
  const value = JSON.parse(await raw.inputValue())
  value.service.mean = 3
  await raw.fill(JSON.stringify(value))
  await btn(d, 'Time & service').click()
  expect.soft(await field(d, 'Mean').inputValue(), 'JSON changed service time').toBe('3')
  await field(d, 'Mean').scrollIntoViewIfNeeded()
  await shot(p, 'raw-mean-current')
  await btn(d, 'Raw input').click()
  expect.soft(JSON.parse(await raw.inputValue()).service.mean).toBe(3)
  await raw.fill('{oops')
  await btn(d, 'Sampling').click()
  await expect(raw).toHaveValue('{oops')
  await btn(d, 'Apply settings').click()
  await expect(d.getByRole('alert')).toBeVisible()
  await expect(peak(p)).toHaveText('48')
  await raw.fill(JSON.stringify(value))
  await btn(d, 'Time & service').click()
  await btn(d, 'Apply settings').click()
  await p.getByTestId('run').click()
  await expect(peak(p)).toHaveText('24')
  await p.getByTestId('metric-peakM').scrollIntoViewIfNeeded()
  await shot(p, 'raw-result-current')
})

test('Invalid metadata must not close the dialog and invalidate a project', async ({ page: p }) => {
  await p.locator('.period').click()
  const d = dlg(p)
  await field(d, 'Analysis year').fill('1')
  expect.soft(await btn(d, 'Apply').isDisabled(), 'year outside 1900..3000').toBe(true)
  await field(d, 'Analysis year').fill('2026')
  await field(d, 'Project').fill('A'.repeat(257))
  expect
    .soft(
      (await btn(d, 'Apply').isDisabled()) || (await field(d, 'Project').inputValue()).length <= 256,
      'invalid project name',
    )
    .toBe(true)
  await field(d, 'Project').fill('School entry')
  await field(d, 'Start time').fill('23:30')
  await field(d, 'Direction').selectOption('out')
  await field(d, 'Day type').selectOption('weekend')
  await field(d, 'Facility').selectOption('ticket')
  await field(d, 'Data type').selectOption('assumption')
  await btn(d, 'Apply').click()
  await expect(p.locator('.crumb')).toContainText('School entry')
  await expect(p.locator('.period')).toContainText('00:30')
  await p.getByTestId('run').click()
  await expect(peak(p)).toHaveText('48')
  await p.getByTestId('save').click()
  await expect(p.getByRole('status').first()).toContainText('Saved')
  await p.reload()
  await expect(p.locator('.crumb')).toContainText('Exit')
  await expect(p.locator('.period')).toContainText('00:30')
})

test('Switching imported timestamps to a file of interval totals uses all counted vehicles', async ({
  page: p,
}) => {
  await settings(p)
  await btn(p, 'Import demand').click()
  const d = dlg(p)
  await field(d, 'Paste').fill('arrival_s\n0\n2\n8')
  await expect(field(d, 'Arrival rule')).toHaveValue('observed')
  await expect(btn(d, 'Apply data')).toBeEnabled()
  await field(d, 'CSV / XLSX').setInputFiles({
    name: 'counts.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('start,end,count_veh\n0,1800,12\n1800,3600,9'),
  })
  await expect(field(d, 'Paste')).toHaveValue(/count_veh/)
  await shot(p, 'counts-after-timestamps-current')
  expect
    .soft(
      (await field(d, 'Arrival rule').inputValue()) === 'observed' &&
        (await btn(d, 'Apply data').isEnabled()),
      'silently treating row starts as timestamps',
    )
    .toBe(false)
  await expect(field(d, 'Arrival rule')).toHaveValue('constant')
  await btn(d, 'Apply data').click()
  await p.getByTestId('run').click()
  await expect(p.getByTestId('metric-arrivals').locator('strong')).toHaveText('21')
  await p.getByTestId('metric-arrivals').scrollIntoViewIfNeeded()
  await shot(p, 'arrivals-21-current')
})

test('A zero-demand simulation cannot establish storage capacity through a design search', async ({
  page: p,
}) => {
  await settings(p)
  await field(p, 'Arrival process').selectOption('constant')
  await field(p, 'Arrival rate').fill('0')
  await p.getByTestId('run').click()
  await expect(p.getByRole('heading', { name: 'No traffic to assess' })).toBeVisible()
  await p.getByTestId('nav-compare').click()
  await field(p, 'Metric').selectOption('exceed')
  await field(p, 'Source and edition').fill('Check total time over storage')
  await field(p, 'Review').selectOption('reviewed')
  await field(p, 'Variable').selectOption('hourly')
  await field(p, 'Step').fill('150')
  await btn(p, 'Scan grid').click()
  await expect(p.locator('.notice').last()).toBeVisible()
  await p.locator('.notice').last().scrollIntoViewIfNeeded()
  await shot(p, 'zero-load-grid-current')
  await expect(p.locator('table tbody tr').filter({ hasText: 'Insufficient' })).toHaveCount(7)
  await expect.soft(btn(p, 'Save as scenario')).toHaveCount(0, { timeout: 500 })
})

test('Advanced menus, class and lane overrides, conflicts, replications and settings recovery', async ({
  page: p,
}) => {
  const d = await advanced(p)
  for (const kind of [
    'exponential',
    'gamma',
    'lognormal',
    'uniform',
    'triangular',
    'empirical',
    'mixture',
    'constant',
  ]) {
    await field(d, 'Service distribution').selectOption(kind)
    await expect(btn(d, 'Apply settings')).toBeEnabled()
  }
  await btn(d, 'Add vehicle').click()
  await field(d, 'Remaining').fill('2')
  await btn(d, 'Vehicles & storage').click()
  await field(d, 'Storage method').selectOption('actual')
  await field(d, 'Reserve').fill('40')
  await expect(btn(d, 'Apply settings')).toBeDisabled()
  await field(d, 'Reserve').fill('1')
  await btn(d, 'Add class').click()
  await btn(d, 'Sidewalk').click()
  await field(d, 'Distance').fill('22')
  await d.getByText('Class-specific services', { exact: true }).click()
  await btn(d, 'Override service time').last().click()
  await field(d, 'Service unit per lane').selectOption('hourly')
  await field(d, 'Service rate per lane').fill('1200')
  await shot(p, 'classes')
  await btn(d, 'Lanes & closures').click()
  await field(d, 'Channels').fill('2')
  await field(d, 'Queue rule').selectOption('expected')
  await btn(d, 'Add override').click()
  await d.getByText(/Storage and service overrides/).click()
  await field(d, 'Gross storage (blank to inherit)').fill('24')
  await btn(d, 'Override service time').first().click()
  await field(d, 'Service unit per lane').selectOption('hourly')
  await field(d, 'Service rate per lane').fill('600')
  await btn(d, 'Add closure').click()
  await field(d, 'Type').selectOption('pause')
  await btn(d, 'Add closure').click()
  await expect(btn(d, 'Apply settings')).toBeDisabled()
  await field(d, 'Start').last().fill('120')
  await field(d, 'End').last().fill('180')
  await shot(p, 'lanes')
  await btn(d, 'Sampling').click()
  await field(d, 'Fixed replications').fill('4')
  await field(d, 'Random stream').selectOption('pilot')
  await btn(d, 'Raw input').click()
  const data = JSON.parse(await field(d, 'DES JSON').inputValue())
  expect(data.laneSpecs[0].service.mean).toBe(6)
  expect(data.classes[1].service.mean).toBe(3)
  await btn(d, 'Apply settings').click()
  await p.getByTestId('run').click()
  await expect(peak(p)).toBeVisible()
  await field(p, 'Replication').selectOption('2')
  await expect(field(p, 'Replication')).toHaveValue('2')
  await btn(p, 'Sampling settings').click()
  await expect(field(d, 'Fixed replications')).toHaveValue('4')
  await btn(d, 'Cancel').click()
})

test('Replay can leave the expanded view after zooming out to the limit', async ({ page: p }) => {
  await btn(p, 'Expand').click()
  await expect(p.locator('.scene')).toHaveClass(/expanded/)
  await btn(p, 'Zoom in').click()
  await btn(p, 'Zoom out').click()
  await p.keyboard.press('Escape')
  await expect(p.locator('.scene')).not.toHaveClass(/expanded/, { timeout: 2000 })
})
test('Replay controls, five chart modes, ten data tabs and trace inspection', async ({ page: p }) => {
  await field(p, 'Speed').selectOption('10')
  await btn(p, 'Play').click()
  await btn(p, 'Pause').click()
  await field(p, 'Playback time').press('End')
  await btn(p, 'Jump to peak').click()
  await expect(p.locator('time')).toHaveText('17:00:18')
  await p.getByTestId('metric-peakM').click()
  await expect(p.locator('.replay-extra[open]').first()).toContainText('48')
  for (const mode of ['x', 'q', 'flow', 'wait', 'risk']) {
    await field(p, 'Chart').selectOption(mode)
    if (['x', 'q', 'flow'].includes(mode)) await field(p, 'Chart range').selectOption('all')
    await btn(p, 'Chart details').click()
    await expect(dlg(p)).toBeVisible()
    await p.keyboard.press('Escape')
  }
  await p.getByText('Events, data tables and calculations', { exact: true }).click()
  await btn(p, 'First overflow').click()
  await btn(p, 'Worst spill').click()
  await btn(p, 'State details').click()
  await expect(dlg(p)).toBeVisible()
  await p.keyboard.press('Escape')
  const ledger = p.locator('.ledger')
  for (const tab of [
    'Metrics',
    'Vehicles',
    'Events',
    'History',
    'Exceedance',
    'Lanes',
    'Boundaries',
    'Statistics',
    'Replications',
    '15 min',
  ]) {
    await btn(ledger, tab).click()
    await expect(ledger.locator('tbody tr').first()).toBeVisible()
    if (tab === 'Vehicles') {
      await btn(ledger, 'Next').click()
      await btn(ledger, 'Previous').click()
    }
  }
  await shot(p, 'ledger')
  await ledger.locator('tbody button').first().click()
  await expect(dlg(p)).toBeVisible()
  await p.keyboard.press('Escape')
  await btn(ledger, 'Calculation details').click()
  await expect(dlg(p)).toContainText('8100')
})

test('Hourly design grid rejects zero and identifies the smallest passing rate; CSV and saved scenario agree', async ({
  page: p,
}) => {
  await p.getByTestId('nav-compare').click()
  await expect(p.locator('.barrow')).toHaveCount(4)
  if (p.viewportSize()!.width <= 980) {
    await expect(btn(p, 'Design criteria')).toBeInViewport()
    await btn(p, 'Design criteria').click()
    await expect(field(p, 'Metric')).toBeInViewport()
  }
  await field(p, 'Metric').selectOption('exceed')
  await expect(field(p, 'Source and edition')).toHaveAttribute('aria-invalid', 'true')
  await expect(btn(p, 'Compare scenarios')).toBeDisabled()
  await expect(btn(p, 'Scan grid')).toBeDisabled()
  await field(p, 'Source and edition').fill('Review design')
  await field(p, 'Review').selectOption('reviewed')
  await field(p, 'Variable').selectOption('hourly')
  await field(p, 'Min').fill('0')
  await expect(btn(p, 'Scan grid')).toBeDisabled()
  await field(p, 'Min').fill('450')
  await field(p, 'Step').fill('150')
  await btn(p, 'Scan grid').click()
  await expect(p.locator('.barrow')).toHaveCount(7)
  await expect(btn(p, 'Save as scenario')).toBeInViewport()
  const download = p.waitForEvent('download')
  await btn(p, 'Export CSV').click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('hourly')
  expect(csv).toContain('1200')
  await shot(p, 'hourly-scan')
  await btn(p, 'Save as scenario').click()
  await expect(p.getByTestId('metric-exceedMinutes').locator('strong')).toHaveText('0')
  await settings(p)
  await p.locator('.setup').getByLabel('Service unit per lane').selectOption('hourly')
  const rate = Number(await field(p.locator('.setup'), 'Service rate per lane').inputValue())
  expect(rate).toBe(1050)
})

test('Import a timestamp series and protect its time references', async ({ page: p }) => {
  await settings(p)
  await btn(p, 'Import demand').click()
  const d = dlg(p)
  await field(d, 'Paste').fill('arrival_s\n0\n2\n1')
  await expect(btn(d, 'Apply data')).toBeDisabled()
  await field(d, 'Paste').fill('arrival_s\n0\n2\n8')
  await btn(d, 'Apply data').click()
  await p.getByTestId('run').click()
  await expect(p.getByTestId('metric-arrivals').locator('strong')).toHaveText('3')
  await p.locator('.period').click()
  await expect.soft(field(d, 'Start time')).toBeDisabled({ timeout: 500 })
  await expect.soft(field(d, 'Period')).toBeDisabled({ timeout: 500 })
})
test('Design variables and simulation metrics change the comparison as requested', async ({ page: p }) => {
  await p.getByTestId('nav-compare').click()
  await expect(p.locator('.barrow')).toHaveCount(4)
  for (const [variable, metric, max, step] of [
    ['service', 'exceed', '5', '1'],
    ['storage', 'peakM', '40', '10'],
    ['lanes', 'meanWait', '3', '1'],
    ['demand', 'p95', '1', '0.25'],
  ]) {
    await field(p, 'Metric').selectOption(metric)
    await field(p, 'Source and edition').fill('QA')
    await field(p, 'Variable').selectOption(variable)
    await field(p, 'Max').fill(max)
    await field(p, 'Step').fill(step)
    await btn(p, 'Scan grid').click()
    await expect(p.locator('.barrow').last()).toContainText(variable)
    await expect(p.locator('.barrow')).toHaveCount(4)
  }
  await field(p, 'Metric').selectOption('risk')
  await field(p, 'Source and edition').fill('QA')
  await field(p, 'Threshold').fill('1.1')
  await expect(btn(p, 'Compare scenarios')).toBeDisabled()
  await field(p, 'Threshold').fill('0.1')
  await btn(p, 'Compare scenarios').click()
  await expect(p.locator('.barrow')).toHaveCount(4)
  await expect(p.locator('table')).toContainText('Insufficient')
  await btn(p, 'Edit active scenario').click()
  await expect(field(p.locator('.setup'), 'Arrival process')).toBeInViewport()
  await p.getByTestId('nav-quick').click()
  await expect(p.getByTestId('quick-Wq')).toBeVisible()
  await p.getByTestId('nav-compare').click()
  await field(p, 'Comparison method').selectOption('quick')
  await btn(p, 'Edit active scenario').click()
  await expect(field(p.locator('.quick-controls'), 'Total arrivals λ')).toBeInViewport()
})
