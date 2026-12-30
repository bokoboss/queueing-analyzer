import { describe, expect, it } from 'vitest'
import Papa from 'papaparse'
import { Workbook } from 'exceljs'
import { calculate, compare, freshCriterion, decision } from '../src/design'
import { examples, metrics, parseProject } from '../src/domain'
import { aiText, chartSvg, createFile, csv, markdown, preview } from '../src/report'
import { selectedSteps } from '../src/report/types'
import { registers } from '../src/report/register'
import { plainEquation } from '../src/report/print'

describe('Reports and reproducible exports', () => {
  it('keeps a zero-load theory example separate from a passing reviewed criterion', async () => {
    const project = examples()
    const s = project.scenarios[0]
    s.mode = 'quick'
    s.quick.lambda = 0
    s.criterion = { ...freshCriterion('Wq'), source: 'Test', status: 'reviewed', threshold: 30 }
    const run = await calculate(s)
    expect(decision(s, run, s.criterion)).toBe('insufficient')
    expect(run.trace.find((x) => x.metricId === 'criterion')?.warnings).toContain('NO_DEMAND')
    expect(markdown({ project, run })).toContain('ค่าที่แสดงเป็นกรณีสมมติ')
    expect(markdown({ project, run, en: true })).toContain('No arrivals.')
  })
  it('C01 follows dependencies from Wq, including the service conversion and waiting probability', async () => {
    const project = examples()
    const s = project.scenarios[0]
    s.mode = 'quick'
    const run = await calculate(s)
    const ctx = { project, run, metric: 'Wq' }
    const ids = selectedSteps(ctx).map((t) => t.metricId)
    expect(ids).toEqual(expect.arrayContaining(['mu', 'rho', 'Wq', 'Pwait']))
    expect(ids).not.toContain('Lq')
    expect(markdown(ctx)).toContain('2/3')
    expect(markdown(ctx)).toContain('16')
    expect(markdown(ctx)).toContain(s.quick.origin)
    expect(markdown(ctx)).not.toContain('Synthetic · G series')
    expect(plainEquation('W_q=\\frac{C}{c\\mu-\\lambda}\\times3600')).toBe('W_q=(C)/(cμ-λ)×3600')
    expect(chartSvg(ctx)).toContain(run.runId)
    s.quick.model = 'M/D/1'
    const fixed = await calculate(s)
    expect(fixed.quick!.Wq).toBeCloseTo(8)
    expect(markdown({ ...ctx, run: fixed })).toContain('ครึ่งหนึ่ง')
  })
  it('C02 presents ledger-derived results and preserves all 300 G08 records', async () => {
    const project = examples()
    const run = await calculate(project.scenarios[0])
    const ctx = { project, run }
    expect(preview(ctx).map((s) => s.number)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1))
    expect(preview({ ...ctx, sections: [7, 8] }).map((s) => s.number)).toEqual([7, 8])
    const md = markdown(ctx)
    expect(md).toContain('กรณีฐาน — บริการ 8 วินาที/คัน')
    expect(md).toContain('ข้อมูลตัวอย่าง ใช้สาธิตเท่านั้น')
    const en = markdown({ ...ctx, en: true })
    expect(en).toContain('Baseline — 8 s/vehicle')
    expect(en).toContain('Sample data for demonstration only.')
    for (const text of [
      '18 s',
      'เข้า 10',
      'ออก 2',
      'Q = 7',
      'N = 8',
      'รับบริการ 1',
      '48 เมตร',
      '840 วินาที',
      '1,560 veh·s',
      '300 | car',
      '8100',
      run.runId,
    ])
      expect(md).toContain(text)
    const data = Papa.parse(await (await createFile(ctx, 'csv')).text(), {
      header: true,
      skipEmptyLines: true,
    })
    expect(data.errors).toEqual([])
    expect(data.data.length).toBe(300)
    expect(data.data.at(-1)).toMatchObject({ id: '300', departure: '3560', runId: run.runId })
    const alt = await calculate(project.scenarios[3])
    const next = markdown({ project, run: alt })
    expect(next).toContain('24 เมตร')
    expect(next).not.toContain('840 วินาที')
    expect(next).not.toContain(run.runId)
  })
  it('C03 rejects changed inputs, safely reopens JSON and keeps event and interval populations distinct', async () => {
    const project = examples()
    const s = project.scenarios[0]
    const run = await calculate(s)
    const ctx = { project, run }
    const data = JSON.parse(await (await createFile(ctx, 'json')).text())
    const reopened = await calculate(parseProject(data).scenarios[0])
    expect(reopened.inputHash).toBe(run.inputHash)
    expect(reopened.des!.metrics).toEqual(run.des!.metrics)
    const tables = Array.from(registers(ctx))
    const rows = (name: string) => tables.find((t) => t.name === name)!.rows
    expect(rows('Spillback Events')).toHaveLength(30)
    expect(rows('Queue History')).toHaveLength(run.des!.history.length)
    expect(rows('Events')).toHaveLength(900)
    s.des.storage = 10
    await expect(createFile(ctx, 'md')).rejects.toThrow('STALE_REPORT')
  })
  it('C03 produces a workbook with raw values, provenance, formulas, all alternatives and a trace index', async () => {
    const project = examples()
    const s = project.scenarios[0]
    const run = await calculate(s)
    const comparison = await compare(project.scenarios, s.criterion)
    const file = await createFile({ project, run, comparison }, 'xlsx')
    const book = new Workbook()
    await book.xlsx.load(await file.arrayBuffer())
    expect(book.getWorksheet('Vehicle Records')!.rowCount).toBe(301)
    expect(book.getWorksheet('Comparison')!.rowCount).toBe(5)
    expect(book.getWorksheet('TraceIndex')!.rowCount).toBe(run.trace.length + 1)
    expect(book.getWorksheet('Formula Checks')!.getCell('C4').value).toMatchObject({ result: 840 })
    expect(book.getWorksheet('CalculationSteps')!.getCell('A2').text).toBe(run.runId)
  })
  it('keeps unavailable quantities explicit for zero demand and instability', async () => {
    const project = examples()
    const s = project.scenarios[0]
    s.des.arrival.kind = 'constant'
    s.des.arrival.rate = 0
    const run = await calculate(s)
    expect(markdown({ project, run })).toContain('เวลารอเฉลี่ย N/A')
    expect(markdown({ project, run })).toContain('ยังประเมินความเพียงพอของพื้นที่ไม่ได้')
    s.mode = 'quick'
    s.quick.lambda = 450
    const unstable = await calculate(s)
    expect(markdown({ project, run: unstable })).toContain('NO_STEADY_STATE')
    expect(unstable.quick!.Wq).toBeNull()
  })
  it('C03 preserves selected replication, both confidence intervals and the original query when the seed changes', async () => {
    const project = examples(true)
    const s = project.scenarios[0]
    s.start = '23:45'
    s.des.arrival.kind = 'fixed'
    s.des.replications = 32
    const run = await calculate(s, 2)
    const ctx = { project, run, en: true }
    const md = markdown(ctx)
    expect(md).toContain('23:45')
    expect(md).toContain('replication 2 / 32')
    const headline = markdown({ ...ctx, sections: [1] })
    expect(headline).toContain('32 runs')
    expect(headline).toContain('P50')
    expect(headline).toContain('P95')
    expect(headline).toContain(run.des!.statistics.hits + '/32')
    expect(headline).not.toContain('Peak occupied length ' + run.des!.metrics.peakM + ' m')
    expect(md).toContain('Wilson 95%')
    expect(md).toContain('Bootstrap Wq 95% (s)')
    const first = JSON.parse(await (await createFile(ctx, 'json')).text())
    s.des.seed++
    await expect(createFile(ctx, 'csv')).rejects.toThrow('STALE_REPORT')
    const next = await calculate(s, 2)
    expect(next.inputHash).not.toBe(first.run.inputHash)
    expect(next.des!.metrics.seed).not.toBe(first.run.des.metrics.seed)
    const replay = await calculate(parseProject(first).scenarios[0], 2)
    expect(replay.des!.statistics).toEqual(run.des!.statistics)
  })
  it('prints compared design inputs, threshold, source, baseline deltas and failed candidates', async () => {
    const project = examples()
    const s = project.scenarios[0]
    const criterion = {
      ...s.criterion,
      metric: 'peakM' as const,
      threshold: 30,
      source: 'Test basis A',
      unit: metrics.peakM[0],
      population: metrics.peakM[1],
    }
    const comparison = await compare([s], criterion, { variable: 'service', low: 3, high: 5, increment: 1 })
    const run = await calculate(s)
    const ctx = { project, run, comparison, en: true }
    const md = markdown(ctx)
    for (const text of ['Test basis A', '30 m', 'exceeds', 'pass', 'service · 3', '95% CI', '-24', '-50'])
      expect(md).toContain(text)
    const tables = Array.from(registers(ctx))
    expect(tables.find((t) => t.name === 'Comparison')!.rows.length).toBe(4)
    expect(
      tables.find((t) => t.name === 'Alternatives')!.rows.some((r) => r[1] === 'service.mean' && r[2] === 3),
    ).toBe(true)
  })
  it('rejects stale report IDs, unknown trace selections and invalid source values', async () => {
    const project = examples()
    const s = project.scenarios[0]
    const run = await calculate(s)
    expect(() => preview({ project, run: { ...run, scenarioId: 'gone' } })).toThrow('REPORT_RUN_MISMATCH')
    await expect(createFile({ project, run, metric: 'missing' }, 'md')).rejects.toThrow(
      'REPORT_UNKNOWN_METRIC',
    )
    await expect(createFile({ project, run, sections: [] }, 'pdf')).rejects.toThrow('REPORT_EMPTY_SELECTION')
    s.des.duration = Number.NaN
    await expect(createFile({ project, run }, 'json')).rejects.toThrow()
  })
  it('keeps formula-like strings inert and excludes free text in a private handoff', async () => {
    const project = examples()
    const s = project.scenarios[0]
    project.client = 'PrivateClient'
    project.name = 'PrivateName'
    s.gateId = 'PrivateGate'
    s.des.classes[0].id = 'PrivateClass'
    s.source = 'PrivateFilename.xlsx'
    s.des.boundaries = [{ name: 'PrivateBoundary', distance: 10 }]
    const run = await calculate(s)
    const ctx = { project, run }
    expect(aiText(ctx)).not.toContain('Private')
    expect(aiText({ ...ctx, redact: false })).toContain('PrivateClient')
    const text = csv({ name: 'example', headers: ['A', 'B', 'C'], rows: [[' =CMD()', -2, '@x']] })
    expect(text).toContain('"\' =CMD()","-2","\'@x"')
  })
})
