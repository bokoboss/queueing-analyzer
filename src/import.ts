import Papa from 'papaparse'
import { decimal } from './decimal'
import type { DemandImportRecord, Scenario } from './domain'
import { seconds, tick } from './des/arrivals'
import type { Period } from './des/types'
export type Mapping = Record<'gate' | 'direction' | 'start' | 'end' | 'value' | 'classId', string>
export function sheet(raw: string) {
  const { data, errors } = Papa.parse<string[]>(raw.replace(/^\uFEFF/, ''), {
    skipEmptyLines: false,
    delimitersToGuess: [',', '\t', ';'],
  })
  if (errors.some((e) => e.code !== 'UndetectableDelimiter')) throw Error('CSV ' + errors[0].message)
  const headers = data.shift()?.map((s) => s.trim()) ?? []
  if (
    !headers.length ||
    headers.some((x) => !x || x.length > 256) ||
    new Set(headers).size !== headers.length
  )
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
  ws.eachRow({ includeEmpty: true }, (r) => {
    if (!r.hasValues) {
      arr.push([''])
      return
    }
    const row = Array.from({ length: ws.columnCount }, (_, j) => {
      const cell = r.getCell(j + 1)
      if (cell.formula) throw Error('FORMULA ' + cell.address)
      if (cell.value instanceof Date) {
        const iso = cell.value.toISOString()
        const epoch = wb.properties.date1904 ? '1904-01-01' : '1899-12-30'
        return iso.slice(iso.startsWith(epoch) ? 11 : 0, -1)
      }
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
    start: match(/^(start|start_s|arrival|arrival_s|timestamp|เริ่ม|เริ่มต้น|เวลาเริ่ม|เวลามาถึง|เวลาเข้า)$/i),
    end: match(/^(end|end_s|สิ้นสุด|เวลาสิ้นสุด|จบ)$/i),
    value: match(/^(count_veh|rate_veh_h|count|rate|จำนวน|จำนวนรถ|จำนวนรถ\s*\(คัน\))$/i),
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
function allocator(entries: ReturnType<typeof shares>, unit: Period['unit']) {
  if (unit === 'rate') {
    const total = entries.reduce((sum, p) => sum + p.weight, 0)
    return (value: number) => entries.map(({ gate, weight }) => ({ gate, value: (value * weight) / total }))
  }
  // Decimal denominators are powers of ten. Align the weights once per import,
  // then rank integer remainders. The stable sort keeps the declared gate order.
  const ratios = entries.map(({ weight }) => decimal(weight))
  const scale = ratios.reduce((max, { d }) => (d > max ? d : max), 1n)
  const weights = ratios.map(({ n, d }) => n * (scale / d))
  const total = weights.reduce((sum, w) => sum + w, 0n)
  return (value: number) => {
    const allocations = entries.map(({ gate }, i) => {
      const numerator = BigInt(value) * weights[i]
      return { gate, value: Number(numerator / total), remainder: numerator % total }
    })
    const left = value - allocations.reduce((sum, p) => sum + p.value, 0)
    const ranked = [...allocations].sort((a, b) =>
      a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1,
    )
    for (const p of ranked.slice(0, left)) p.value++
    return allocations
  }
}
export function periods(
  raw: string,
  map: Mapping,
  s: Scenario,
  kind: ImportKind,
  unit: Period['unit'],
  split = '',
  file = 'Paste',
  sheetName = '',
) {
  if (split.length > 8000 || file.length > 256) throw Error('SOURCE_LENGTH')
  const evidence: DemandImportRecord = {
    file,
    sheet: sheetName,
    gate: s.gateId,
    direction: s.direction,
    origin: s.date + 'T' + s.start,
    kind,
    unit: kind === 'observed' ? 'timestamp' : unit,
    split,
    mapping: {},
    rows: [],
  }
  const weights = shares(split, s.gateId)
  if (weights.length && (map.gate || kind === 'observed')) throw Error('ALREADY_ASSIGNED')
  const allocate = weights.length ? allocator(weights, unit) : null
  const { headers, data } = sheet(raw)
  const get = (r: string[], key: keyof Mapping) => r[headers.indexOf(map[key])]?.trim() ?? ''
  const demand: Period[] = [],
    times: number[] = [],
    classIds: string[] = [],
    groups = new Map<string, number>()
  const used = (
    [
      ...(kind === 'observed' ? ['start'] : ['start', 'end', 'value']),
      ...['gate', 'direction', ...(kind === 'observed' ? ['classId'] : [])].filter(
        (k) => map[k as keyof Mapping],
      ),
    ] as (keyof Mapping)[]
  ).map((k) => (evidence.mapping[k] = map[k]))
  if (used.some((k) => !headers.includes(k)) || new Set(used).size !== used.length) throw Error('MAP_COLUMNS')
  if (
    kind !== 'observed' &&
    (/pcu|pce|รถยนต์นั่งเทียบเท่า/i.test(map.value) ||
      (/count/i.test(map.value) && unit !== 'count') ||
      (/rate/i.test(map.value) && unit !== 'rate') ||
      (unit === 'rate' && (kind === 'fixed' || kind === 'platoon')))
  )
    throw Error('COUNT_RATE')
  const origin = Date.parse(s.date + 'T' + s.start + ':00Z')
  const from = -tick(s.des.warmup),
    until = tick(s.des.duration),
    day = 86400000
  function parseTime(v: string) {
    if (/^\d\d?:\d\d(:\d\d(\.\d+)?)?$/.test(v)) {
      const [h, m, a = 0] = v.split(':').map(Number)
      if (h > 23 || m > 59 || a >= 60) return NaN
      if (until - from > day) throw Error('USE_DATE_AND_TIME')
      const t = (h * 3600 + m * 60) * 1000 + tick(a) - (((origin % day) + day) % day)
      // Choose the unique civil day in the half-open observation window.
      return seconds(t + day * Math.ceil((from - t) / day))
    }
    if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v)) {
      const base = v.slice(0, 16).replace(' ', 'T')
      const date = Date.parse(base + ':00Z')
      const sec = Number(v.slice(17) || 0)
      if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 16) !== base || sec >= 60)
        return NaN
      return seconds(date - origin + tick(sec))
    }
    if (!/^-?\d+(\.\d+)?$/.test(v)) return NaN
    return seconds(tick(Number(v)))
  }
  let last = seconds(from)
  data.forEach((r, i) => {
    if (r.length === 1 && !r[0].trim()) return
    const fail = (col: string): never => {
      throw Error('Row ' + (i + 2) + ' · ' + col)
    }
    if (r.length !== headers.length) fail('FIELDS')
    for (const key of used) if (r[headers.indexOf(key)].length > 256) fail(key)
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
      if (start < last || start >= seconds(until)) fail('TIME_ORDER')
      evidence.rows.push([
        i + 2,
        get(r, 'start'),
        '',
        '',
        map.classId ? get(r, 'classId') : '',
        start,
        null,
        1,
      ])
      times.push(start)
      last = start
      if (map.classId) {
        if (!s.des.classes.some((x) => x.id === get(r, 'classId'))) fail(map.classId)
        classIds.push(get(r, 'classId'))
      }
      return
    }
    let end = parseTime(get(r, 'end'))
    if (until - from === day && tick(end) === from && /^\d\d?:/.test(get(r, 'end'))) end = seconds(until)
    const val = get(r, 'value')
    let value = Number(val)
    if (!Number.isFinite(end) || end <= start) fail(map.end)
    if (
      !/^\d+(\.\d+)?$/.test(val) ||
      !Number.isFinite(value) ||
      (unit === 'count' && !Number.isInteger(value))
    )
      fail(map.value)
    if (value > 1e6) fail('MAX_1000000')
    const entries = allocate ? allocate(value) : [{ gate, value }]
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
    evidence.rows.push([i + 2, get(r, 'start'), get(r, 'end'), val, '', start, end, value])
    demand.push({ start, end, unit, value, kind: kind === 'platoon' ? 'constant' : kind })
  })
  if (!times.length && !demand.length) throw Error('GATE / DIRECTION')
  if (kind !== 'observed' && last !== seconds(until)) throw Error('END ≠ ' + s.des.duration + ' s')
  return {
    groups,
    evidence,
    arrival: {
      ...s.des.arrival,
      kind: kind === 'observed' || kind === 'platoon' ? kind : ('profile' as const),
      periods: demand,
      times,
      classIds,
    },
  }
}
