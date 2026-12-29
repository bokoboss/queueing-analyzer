import { expect, it } from 'vitest'
import { Workbook } from 'exceljs'
import { examples, importMatches, parseProject, rateAtImport, timeLabel } from '../src/domain'
import { calculate, compare, freshCriterion } from '../src/design'
import { excel, guess, periods, sheet } from '../src/import'
import { aiText, chartSvg, createFile, markdown, preview } from '../src/report'
import { plainEquation } from '../src/report/print'
import { spillCheck } from '../src/report/workbook'
import { registers } from '../src/report/register'

it('retains true XLSX civil dates, ms, source row numbers, class and day rollover with an empty row', async () => {
  const p = examples(),
    s = p.scenarios[0]
  s.start = '23:59'
  const wb = new Workbook(),
    ws = wb.addWorksheet('In')
  ws.addRows([
    ['timestamp', 'classId'],
    [new Date('2026-12-29T23:59:59.954Z'), 'car'],
    [],
    [new Date('2026-12-30T00:00:00.011Z'), 'car'],
  ])
  const buf = await wb.xlsx.writeBuffer()
  const { raw, sheetName } = await excel(new File([new Uint8Array(buf)], 'source.xlsx'))
  const map = guess(sheet(raw).headers)
  const result = periods(raw, map, s, 'observed', 'count', '', 'source.xlsx', sheetName)
  expect(result.arrival.times).toEqual([59.954, 60.011])
  expect(result.evidence.rows.map((r) => r[0])).toEqual([2, 4])
  expect(() => periods(raw.replace('2026-12-30', '2026-12-31'), map, s, 'observed', 'count')).toThrow('Row 4')
  expect(timeLabel(s, 60.011, true)).toBe('2026-12-30 00:00:00.011')
  expect(timeLabel(s, 60.011)).toBe('2026-12-30 00:00:00.011')
  s.des.arrival = result.arrival
  s.demandImport = result.evidence
  const run = await calculate(s)
  const text = markdown({ project: p, run, en: true })
  expect(text).toContain('source.xlsx')
  expect(text).toContain('2026-12-30T00:00:00.011')
  expect(importMatches(parseProject(JSON.parse(JSON.stringify(p))).scenarios[0])).toBe(true)
  s.des.arrival.times[0] = 1
  expect(importMatches(s)).toBe(false)
  expect(markdown({ project: p, run: await calculate(s), en: true })).toContain('historical')
})
it('rejects invalid calendar, day ambiguity, rounding across T, wrong schema and PCU as vehicles', () => {
  const p = examples(),
    s = p.scenarios[0]
  const load = (v: string) => periods('arrival\n' + v, guess(['arrival']), s, 'observed', 'count')
  expect(() => load('2026-02-30 17:01:01')).toThrow('Row 2')
  s.date = '2026-03-02'
  expect(() => load('2026-02-30 17:01:01')).toThrow('Row 2')
  expect(() => load('17:59:59.9995')).toThrow('TIME_ORDER')
  expect(load('2026-03-02 17:01:00.0005').arrival.times[0]).toBe(60.001)
  s.des.duration = 90000
  expect(() => load('17:01:00')).toThrow('USE_DATE_AND_TIME')
  expect(() => parseProject({ schemaVersion: 3, project: p })).toThrow('UNSUPPORTED_SCHEMA_VERSION')
  expect(() =>
    periods(
      'start,end,pcu\n0,90000,12',
      { ...guess(['start', 'end']), value: 'pcu' },
      s,
      'constant',
      'count',
    ),
  ).toThrow('COUNT_RATE')
})
it('links allocation arithmetic to the source and normalizes contiguous ms boundaries', async () => {
  const p = examples(),
    s = p.scenarios[0]
  const raw = 'start,end,count_veh\n0,900,125\n900.0002,3600,375'
  const x = periods(raw, guess(sheet(raw).headers), s, 'constant', 'count', 'A=60,B=40')
  expect(x.evidence.rows[0]).toEqual([2, '0', '900', '125', '', 0, 900, 75])
  expect(x.evidence.rows.map((r) => rateAtImport(r, 'count'))).toEqual([300, 300])
  s.des.arrival = x.arrival
  s.demandImport = x.evidence
  const run = await calculate(s)
  expect(run.des!.metrics.arrivals).toBe(300)
  const tables = Array.from(registers({ project: p, run }))
  expect(tables.find((t) => t.name === 'Imported Demand')!.rows[0].at(-1)).toBe(300)
  expect(tables.find((t) => t.name === 'Run Metadata')!.rows).toContainEqual(['window_s', '[0, 3600)'])
})
it('uses the admitted measurement cohort for workbook mean after warm-up and rejection', async () => {
  const project = examples(),
    s = project.scenarios[0]
  Object.assign(s.des, { warmup: 4, duration: 10, lossK: 2 })
  Object.assign(s.des.arrival, { kind: 'observed', times: [-4, -3, 0, 5, 6] })
  const run = await calculate(s)
  expect(run.des!.metrics).toMatchObject({ sampleSize: 1, rejected: 2, meanWait: 7 })
  const wb = new Workbook()
  await wb.xlsx.load(await (await createFile({ project, run }, 'xlsx')).arrayBuffer())
  const sheet = wb.getWorksheet('Vehicle Records')!
  expect(sheet.getColumn('U').values.filter((v) => typeof v === 'number')).toEqual([7])
  expect(wb.getWorksheet('Formula Checks')!.getCell('C3').value).toMatchObject({
    formula: "AVERAGE('Vehicle Records'!U2:U6)",
    result: 7,
  })
  expect(spillCheck(50000, 2)).toBe("SUM('Spillback Events'!C2:C50001)")
  expect(spillCheck(50001, 2)).toBe("SUM('Period Results'!J2:J3)")
})
it('does not apply default storage to an overridden lane or reveal class links by name', async () => {
  const project = examples(),
    s = project.scenarios[0]
  s.des.classes[0].id = 'PrivateTruck'
  s.des.laneSpecs = [
    {
      lane: 1,
      storage: 12,
      allowed: ['PrivateTruck'],
      byClass: { PrivateTruck: { ...s.des.service, mean: 13 } },
    },
  ]
  Object.assign(s.des.arrival, {
    kind: 'observed',
    times: [0, 1, 2],
    classIds: ['PrivateTruck', 'PrivateTruck', 'PrivateTruck'],
  })
  const run = await calculate(s)
  const ctx = { project, run, en: true }
  expect(run.des!.metrics).toMatchObject({ peakM: 18, peakExcess: 6 })
  expect(preview(ctx)[0].tables[0].rows[0].at(-1)).toBe('By lane')
  const text = aiText(ctx)
  expect(text).not.toContain('Private')
  expect(text).toContain('byClass.C1.mean | 13')
  expect(text).toContain('allowed\\[0\\] | C1')
  expect(text).toContain('classIds\\[0\\] | C1')
  expect(chartSvg(ctx)).toContain('Lane-specific boundaries')
})
it('keeps a primary risk estimate separate from its confirmed design result and paired baseline', async () => {
  const project = examples(),
    s = project.scenarios[0]
  Object.assign(s.des, { replications: 30, maxRuns: 600, precision: 0.05 })
  Object.assign(s.des.arrival, { kind: 'fixed', count: 30 })
  s.criterion = { ...freshCriterion('risk'), threshold: 0.4, source: 'Regression example' }
  const comparison = await compare([s], s.criterion, { variable: 'service', low: 4, high: 5, increment: 1 })
  const run = await calculate(s)
  const ctx = { project, run, comparison, en: true, summary: true }
  const conclusion = preview(ctx)
    .find((x) => x.number === 21)!
    .paragraphs.join(' ')
  expect(conclusion).toContain('Wilson half-width exceeds')
  expect(conclusion).toContain('Maximum service time (s/veh) · 4–5 step 1')
  expect(conclusion).toContain('Meets the project criterion at 5')
  expect(conclusion).toContain(comparison.at(-1)!.runId)
  const id = comparison.at(-1)!.pairedBaseline!.runId
  const sheet = [...registers(ctx)].find((t) => t.name === 'Comparison Steps')!
  expect(sheet.rows.some((r) => r[0] === id)).toBe(true)
  expect(await (await createFile(ctx, 'md')).text()).toContain(id)
})

it('rejects results with altered comparison snapshots or IDs', async () => {
  const project = examples(),
    s = project.scenarios[0],
    run = await calculate(s)
  const comparison = await compare([s], s.criterion)
  comparison[0].scenario.des.storage++
  await expect(createFile({ project, run, comparison }, 'md')).rejects.toThrow('STALE_COMPARISON')
  run.des!.runId = 'other'
  expect(() => preview({ project, run })).toThrow('REPORT_RUN_MISMATCH')
})
it('keeps grouped exponents in editable linear equations and later platoons in plots', async () => {
  expect(plainEquation('\\rho^{n-c}')).toBe('ρ^(n-c)')
  expect(plainEquation('e^{\\ell_n-b}')).toBe('e^(ℓ_n-b)')
  const project = examples(),
    s = project.scenarios[0]
  s.des.arrival.offset = 240
  const run = await calculate(s)
  expect(chartSvg({ project, run, en: true })).toContain('0–3,600 s')
})
