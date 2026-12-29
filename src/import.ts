import Papa from 'papaparse'
import type { Scenario } from './domain'
import type { Period } from './des/types'
export type Mapping = Record<'gate' | 'direction' | 'start' | 'end' | 'value' | 'classId', string>
export function sheet(raw: string) {
  const { data, errors } = Papa.parse<string[]>(raw.trim(), {
    skipEmptyLines: true,
    delimitersToGuess: [',', '\t', ';'],
  })
  if (errors.some((e) => e.code !== 'UndetectableDelimiter')) throw Error('CSV ' + errors[0].message)
  const headers = data.shift()?.map((s) => s.trim()) ?? []
  if (!headers.length || headers.some((x) => !x) || new Set(headers).size !== headers.length)
    throw Error('HEADERS')
  return { headers, data }
}
export async function excel(file: File) {
  if (file.size > 15e6) throw Error('MAX_15_MB')
  if (!file.name.toLowerCase().endsWith('.xlsx')) return { raw: await file.text(), sheetName: '' }
  const { Workbook } = await import('exceljs')
  const wb = new Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const ws = wb.worksheets[0]
  if (!ws || ws.rowCount > 250001 || ws.columnCount > 256) throw Error('SHEET_SIZE')
  const arr: string[][] = []
  ws.eachRow((r) => {
    const row = Array.from({ length: ws.columnCount }, (_, j) => {
      const cell = r.getCell(j + 1)
      if (cell.formula) throw Error('FORMULA ' + cell.address)
      if (cell.value instanceof Date) return cell.value.toISOString().slice(11, 19)
      return cell.text
    })
    arr.push(row)
  })
  return { raw: Papa.unparse(arr), sheetName: ws.name }
}
export function guess(h: string[]): Mapping {
  const match = (r: RegExp) => h.find((x) => r.test(x)) ?? ''
  return {
    gate: match(/^(gate|gateid|ประตู)$/i),
    direction: match(/^(direction|ทิศทาง)$/i),
    start: match(/^(start|start_s|arrival|arrival_s|timestamp|เริ่ม)$/i),
    end: match(/^(end|end_s|สิ้นสุด)$/i),
    value: match(/^(count_veh|rate_veh_h|count|rate|จำนวน)$/i),
    classId: match(/^(class|classid|class_id|ประเภทรถ)$/i),
  }
}
export type ImportKind = 'fixed' | 'constant' | 'poisson' | 'observed' | 'platoon'
/** Allocate unlabelled totals only. Count remainders use stable input order for ties. */
export function shares(text: string, target: string) {
  if (!text.trim()) return []
  const entries = text.split(',').map((pair) => {
    const parts = pair.split('=').map((x) => x.trim())
    const [gate, n] = parts,
      weight = Number(n)
    if (parts.length !== 2 || !gate || !/^\d+(\.\d+)?$/.test(n) || weight > 100) throw Error('SHARE_FORMAT')
    return { gate, weight }
  })
  if (new Set(entries.map((e) => e.gate)).size !== entries.length || !entries.some((e) => e.gate === target))
    throw Error('SHARE_GATES')
  if (Math.abs(entries.reduce((a, b) => a + b.weight, 0) - 100) > 1e-8) throw Error('SHARES_SUM_100')
  return entries
}
function allocate(entries: ReturnType<typeof shares>, value: number, unit: Period['unit']) {
  const total = entries.reduce((sum, p) => sum + p.weight, 0)
  const allocations = entries.map(({ gate, weight }) => {
    const exact = (value * weight) / total
    return { gate, value: unit === 'count' ? Math.floor(exact) : exact, remainder: exact - Math.floor(exact) }
  })
  if (unit === 'count') {
    const left = value - allocations.reduce((sum, p) => sum + p.value, 0)
    for (const p of [...allocations].sort((a, b) => b.remainder - a.remainder).slice(0, left)) p.value++
  }
  return allocations
}
export function periods(
  raw: string,
  map: Mapping,
  s: Scenario,
  kind: ImportKind,
  unit: Period['unit'],
  split = '',
) {
  const weights = shares(split, s.gateId)
  if (weights.length && (map.gate || kind === 'observed')) throw Error('ALREADY_ASSIGNED')
  const { headers, data } = sheet(raw)
  const get = (r: string[], key: keyof Mapping) => r[headers.indexOf(map[key])]?.trim() ?? ''
  const demand: Period[] = [],
    times: number[] = [],
    classIds: string[] = [],
    groups = new Map<string, number>()
  const used = (
    [
      ...(kind === 'observed' ? ['start'] : ['start', 'end', 'value']),
      ...['gate', 'direction', 'classId'].filter((k) => map[k as keyof Mapping]),
    ] as (keyof Mapping)[]
  ).map((k) => map[k])
  if (used.some((k) => !headers.includes(k)) || new Set(used).size !== used.length) throw Error('MAP_COLUMNS')
  if (
    kind !== 'observed' &&
    ((/count/i.test(map.value) && unit !== 'count') ||
      (/rate/i.test(map.value) && unit !== 'rate') ||
      (unit === 'rate' && (kind === 'fixed' || kind === 'platoon')))
  )
    throw Error('COUNT_RATE')
  const origin = Date.parse(s.date + 'T' + s.start + ':00Z')
  function parseTime(v: string) {
    if (/^\d\d?:\d\d(:\d\d(\.\d+)?)?$/.test(v)) {
      const [h, m, a = 0] = v.split(':').map(Number)
      if (h > 23 || m > 59 || a >= 60) return NaN
      const t = h * 3600 + m * 60 + a - (origin % 86400000) / 1000
      return t < -s.des.warmup ? t + 86400 : t
    }
    if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v))
      return (Date.parse(v.replace(' ', 'T') + 'Z') - origin) / 1000
    return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN
  }
  let last = -s.des.warmup
  data.forEach((r, i) => {
    const fail = (col: string): never => {
      throw Error('Row ' + (i + 2) + ' · ' + col)
    }
    if (r.length !== headers.length) fail('FIELDS')
    const gate = map.gate ? get(r, 'gate') : s.gateId,
      dir = map.direction ? get(r, 'direction') : s.direction
    if (!gate || !['in', 'out'].includes(dir)) fail('gate / direction')
    const start = parseTime(get(r, 'start'))
    if (!Number.isFinite(start)) fail(map.start)
    const key = gate + ' / ' + dir
    const relevant = gate === s.gateId && dir === s.direction
    if (kind === 'observed') {
      groups.set(key, (groups.get(key) ?? 0) + 1)
      if (!relevant) return
      if (start < last || start >= s.des.duration) fail('TIME_ORDER')
      times.push(start)
      last = start
      if (map.classId) {
        if (!s.des.classes.some((x) => x.id === get(r, 'classId'))) fail(map.classId)
        classIds.push(get(r, 'classId'))
      }
      return
    }
    const end = parseTime(get(r, 'end')),
      val = get(r, 'value')
    let value = Number(val)
    if (!Number.isFinite(end) || end <= start) fail(map.end)
    if (
      !/^\d+(\.\d+)?$/.test(val) ||
      !Number.isFinite(value) ||
      (unit === 'count' && !Number.isInteger(value))
    )
      fail(map.value)
    if (value > 1e6) fail('MAX_1000000')
    const entries = weights.length ? allocate(weights, value, unit) : [{ gate, value }]
    for (const part of entries) {
      const label = part.gate + ' / ' + dir
      groups.set(
        label,
        (groups.get(label) ?? 0) + (unit === 'count' ? part.value : (part.value * (end - start)) / 3600),
      )
      if (part.gate === s.gateId) value = part.value
    }
    if (!relevant) return
    if (last !== start) fail(start < last ? 'OVERLAP' : 'GAP')
    last = end
    demand.push({ start, end, unit, value, kind: kind === 'platoon' ? 'constant' : kind })
  })
  if (!times.length && !demand.length) throw Error('GATE / DIRECTION')
  if (kind !== 'observed' && last !== s.des.duration) throw Error('END ≠ ' + s.des.duration + ' s')
  return {
    groups,
    arrival: {
      ...s.des.arrival,
      kind: kind === 'observed' || kind === 'platoon' ? kind : ('profile' as const),
      periods: demand,
      times,
      classIds,
    },
  }
}
