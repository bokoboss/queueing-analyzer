import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Replay } from '../src/Replay'
import { exampleDes, simulate, type DesInput } from '../src/des'
import { scenario } from '../src/domain'

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})
afterEach(() => vi.unstubAllGlobals())

function preview(d: DesInput, en = false, guided = false) {
  const r = simulate(d, 'test')
  const s = { ...scenario('A', true), start: '17:00', des: d }
  return renderToStaticMarkup(
    createElement(Replay, {
      r,
      s,
      en,
      inspect: vi.fn(),
      rerun: vi.fn(),
      snapshotDetails: vi.fn(),
      onSampling: vi.fn(),
      sidePanel: guided ? 'trial rate' : undefined,
      trialPanel: 'compact trial',
    }),
  )
}

it('leads with the measured period, explains the peak using the trace and leaves the ledger folded', () => {
  const html = preview(exampleDes())
  expect(html).toContain('แถวรถเกินพื้นที่ 18 เมตร')
  expect(html.indexOf('แถวรถเกินพื้นที่')).toBeLessThan(html.indexOf('<canvas'))
  expect(html).toContain('17:00:18 · มีรถรอ 7 คัน และรถที่จุดบริการ 1 คัน')
  expect(html).toContain('8 คัน × 6 เมตรต่อคัน = 48 เมตร')
  expect(html).toContain('รวมเวลาล้นทั้งช่วง 14 นาที')
  expect(html).toContain('compact trial')
  expect(html).not.toContain('class="card panel ledger"')
  expect(html).toContain('class="panel chart-panel"')
  for (const id of ['peakM', 'arrivals', 'meanWait', 'exceedMinutes'])
    expect(html).toContain('data-testid="metric-' + id + '"')
})

it('uses per-path net space and distinguishes an exact fit from spare space', () => {
  const d = exampleDes(3)
  d.reserve = 6
  expect(preview(d, true)).toContain('Queue reached the limit')
  d.reserve = 0
  const html = preview(d, true, true)
  expect(html).toContain('Space left · 6 m')
  expect(html).toContain('trial rate')
  expect(html).not.toContain('compact trial')
  expect(html).not.toContain('class="panel chart-panel"')
})

it('avoids positive conclusions when no vehicles were measured or arrivals were turned away', () => {
  const d = exampleDes()
  d.arrival.kind = 'observed'
  d.arrival.times = []
  const html = preview(d)
  expect(html).toContain('ยังประเมินพื้นที่ไม่ได้')
  expect(html).not.toContain('อยู่ในพื้นที่')
  expect(html).not.toContain('พื้นที่เหลือ')
  d.initialQueue = 7
  const initial = preview(d)
  expect(initial).toContain('แถวรถเกินพื้นที่ 12 เมตร')
  expect(initial).toContain('เริ่มช่วงวัดด้วยรถ 7 คัน')
  expect(initial).toContain('ไม่มีรถใหม่')
  d.initialQueue = 0
  d.arrival.times = [0, 1, 2]
  d.lossK = 1
  const lost = preview(d)
  expect(lost).toContain('รับรถเพิ่มไม่ได้ 2 คัน')
  expect(lost).not.toContain('พื้นที่เหลือ')
})

it('distinguishes the longest queue from the worst overflow and accounts for actual body lengths and gaps', () => {
  const d = exampleDes()
  d.arrival.kind = 'observed'
  d.arrival.times = [0, 10, 11, 12]
  d.arrival.classIds = ['bus', 'car', 'car', 'car']
  d.classes.push({ id: 'bus', length: 15, gap: 2, weight: 1 })
  d.queue = 'shortest'
  d.lanes = 2
  d.geometry = 'actual'
  d.laneSpecs = [
    { lane: 1, storage: 0, allowed: ['bus'] },
    { lane: 2, storage: 30, allowed: ['car'] },
  ]
  const html = preview(d)
  expect(html).toContain('ล้นมากที่สุดที่ช่อง 1 ใช้ระยะ 15 เมตร จากพื้นที่ 0 เมตร')
  expect(html).toContain('17:00:12 · ช่อง 2 · มีรถรอ 2 คัน')
  expect(html).toContain('ความยาวรถรวม 15 เมตร + ช่องว่าง 2 เมตร = 17 เมตร')
})

it('includes the split distance once for a shared line and flags incomplete waits', () => {
  const d = exampleDes()
  d.lanes = 2
  d.duration = 1
  d.drain = 0
  d.arrival.kind = 'observed'
  d.arrival.times = [0, 0, 0, 0, 0]
  const html = preview(d)
  expect(html).toContain('แถวร่วม · มีรถรอ 3 คัน')
  expect(html).toContain('3 คัน × 6 เมตรต่อคัน + ระยะถึงจุดแยก 6 เมตร = 24 เมตร')
  expect(html).toContain('ยังมีรถค้างเมื่อสิ้นการติดตาม')
  expect(html).toContain('ข้อมูลไม่ครบ')
})

it('places run count and uncertainty warnings ahead of a stochastic result', () => {
  const d = exampleDes()
  d.arrival.kind = 'fixed'
  d.arrival.count = 15
  const html = preview(d)
  expect(html).toContain('ผลเบื้องต้น')
  expect(html).toContain('จาก 1 รอบสุ่ม')
  expect(html).toContain('จำนวนรอบต่ำกว่าขั้นต่ำที่กำหนด (30 รอบ)')
  expect(html).toContain('ตั้งค่าการสุ่ม')
  expect(html.indexOf('ผลเบื้องต้น')).toBeLessThan(html.indexOf('metric-peakM'))
})
