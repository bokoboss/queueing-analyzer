import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { analyze, exampleQuick, quickSchema, type QuickInput } from '../src/analytical'
import { recommend, serviceInput, serviceRate, type Answers } from '../src/analytical/guide'
import { Quick } from '../src/analytical/Quick'

const base: Answers = {
  arrivals: 'random',
  c: 1,
  routing: 'shared',
  time: 'random',
  sd: 0,
  admission: 'unlimited',
  K: 5,
}

describe('theory model guide', () => {
  const supported: [Partial<Answers>, QuickInput['model']][] = [
    [{}, 'M/M/1'],
    [{ time: 'fixed' }, 'M/D/1'],
    [{ time: 'measured', sd: 2 }, 'M/G/1'],
    [{ c: 3 }, 'M/M/c'],
    [{ admission: 'reject' }, 'M/M/1/K'],
    [{ admission: 'reject', c: 3 }, 'M/M/c/K'],
  ]
  it.each(supported)('maps %o to %s without overwriting rates', (fields, model) => {
    const input = { ...exampleQuick(), ...serviceInput(367, true) }
    const { patch } = recommend({ ...base, ...fields })
    expect(patch?.model).toBe(model)
    const next = quickSchema.parse({ ...input, ...patch })
    expect(next.enteredRate).toBe(367)
    expect(next.lambda).toBe(300)
    expect(next.sd).toBe(fields.sd ?? 0)
    expect(analyze(next, 'guide').mu).toBe(367)
  })
  it('distinguishes a total limit from the limit per separate line', () => {
    const finite: Answers = { ...base, admission: 'reject', c: 3, K: 2 }
    expect(recommend(finite)).toEqual({ missing: 'K' })
    const split = recommend({ ...finite, routing: 'split' }).patch
    expect(split).toMatchObject({ independent: true, K: 2, c: 3 })
    const r = analyze({ ...exampleQuick(), ...split }, 'guide')
    expect(r.lambda).toBe(100)
    expect(r.capacity).toBe(450)
    expect(recommend({ ...finite, c: 1, routing: 'split' }).patch?.independent).toBe(false)
  })
  it('declines incompatible assumptions or unanswered questions', () => {
    const choices: Partial<Answers>[] = [
      { arrivals: '' },
      { arrivals: 'unknown' },
      { arrivals: 'pattern' },
      { time: '' },
      { time: 'measured', sd: 0 },
      { time: 'fixed', c: 2 },
      { time: 'measured', sd: 2, c: 2 },
      { c: 0 },
      { c: 1.5 },
      { c: 2049 },
      { c: 2, routing: 'other' },
      { admission: '' },
      { admission: 'reject', time: 'fixed' },
      { admission: 'reject', time: 'measured', sd: 2 },
      { admission: 'reject', K: 0 },
      { admission: 'reject', K: 100001 },
    ]
    for (const choice of choices) expect(recommend({ ...base, ...choice }).patch).toBeUndefined()
  })
})

describe('theory service entry', () => {
  it('gives the same wait from seconds and an hourly rate per server', () => {
    const seconds = serviceInput(8, false)
    const hourly = serviceInput(450, true)
    expect(serviceRate(seconds)).toBe(450)
    expect(hourly.service).toBe(8)
    for (const input of [seconds, hourly]) {
      const r = analyze({ ...exampleQuick(), ...input }, 'guide')
      expect(r).toMatchObject({ Wq: 16, W: 24, mu: 450 })
    }
  })
  it('preserves exact hourly inputs at critical demand and clears them after editing seconds', () => {
    const hourly = serviceInput(367, true)
    const initial = { ...exampleQuick(), lambda: 367, ...hourly }
    expect(serviceRate(initial)).toBe(367)
    expect(analyze(initial, 'guide').stable).toBe(false)
    const updated = { ...initial, ...serviceInput(8, false) }
    expect(updated.enteredRate).toBeUndefined()
    expect(analyze(updated, 'guide').mu).toBe(450)
  })
  it('never treats invalid rates as valid service times', () => {
    for (const rate of [-1, 0, 1e-307, 0.001, 3600001, NaN, Infinity]) {
      const input = { ...exampleQuick(), ...serviceInput(rate, true) }
      expect(quickSchema.safeParse(input).success).toBe(false)
    }
  })
})

describe('plain-language theory results', () => {
  function render(patch: Partial<QuickInput>, en = false) {
    const input = { ...exampleQuick(), ...patch }
    return renderToStaticMarkup(
      createElement(Quick, {
        input,
        en,
        result: analyze(input, 'guide'),
        inspect: () => undefined,
        run: () => undefined,
        onChange: () => undefined,
      }),
    )
  }
  it('shows an understandable summary before technical details', () => {
    const html = render({})
    expect(html).toContain('ใช้ข้อมูลแยกจากการจำลอง')
    expect(html).toContain('รอก่อนรับบริการเฉลี่ย 16 วินาที')
    expect(html).toContain('66.7%')
    expect(html).toContain('อย่างน้อย 95% ของเวลา มีรถในระบบไม่เกิน 7 คัน')
    expect(html.indexOf('quick-reading')).toBeLessThan(html.indexOf('q-equation'))
    expect(html).toContain('คัน/ชั่วโมง')
    expect(html).toContain('วินาที/คัน')
  })
  it('avoids presenting a wait when demand is zero or exceeds capacity', () => {
    const empty = render({ lambda: 0 })
    expect(empty).toContain('ดูผลสมมติ')
    expect(empty).not.toContain('quick-Wq')
    const saturated = render({ lambda: 450 }, true)
    expect(saturated).toContain('Unstable system')
    expect(saturated).not.toContain('quick-Wq')
  })
  it('explains rejected arrivals separately from waits for admitted people', () => {
    const html = render(
      { model: 'M/M/c/K', unit: 'person', c: 2, independent: true, K: 4, lambda: 1500 },
      true,
    )
    expect(html).toContain('Results per line')
    expect(html).toContain('750 people/h')
    expect(html).toContain('Chance of rejection')
    expect(html).toContain('Waits include admitted arrivals only.')
  })
})
