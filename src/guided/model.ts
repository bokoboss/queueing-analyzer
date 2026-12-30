import { tick, seconds } from '../des/clock'
import { display } from '../trace'
import { um, metres } from '../des/scheduler'
import { translate } from '../ui'
import { validService, type ServiceUnit } from '../serviceRate'

export type Draft = {
  gate: string
  direction: 'เข้า' | 'ออก'
  start: string
  end: string
  input: 'total' | 'table' | 'times'
  total: string
  table: string
  times: string
  sampleRows: { table: boolean; times: boolean }
  zero: boolean
  pattern: 'even' | 'group' | 'unsure' | ''
  size: string
  gap: string
  lanes: number
  // Keep seconds unrounded across unit switches. Only the DES engine rounds to milliseconds.
  service: string
  serviceUnit: ServiceUnit
  storage: string
  pitch: string
  initial: string
}
export const fresh: Draft = {
  gate: 'ประตู A',
  direction: 'เข้า',
  start: '07:00',
  end: '08:00',
  input: 'total',
  total: '',
  table: '',
  times: '',
  sampleRows: { table: false, times: false },
  zero: false,
  pattern: '',
  size: '10',
  gap: '2',
  lanes: 1,
  service: '',
  serviceUnit: 'seconds',
  storage: '',
  pitch: '6',
  initial: '0',
}
export const sample: Draft = { ...fresh, total: '300', pattern: 'group', service: '8', storage: '30' }
export const usesSampleRows = (d: Draft) => d.input !== 'total' && d.sampleRows[d.input]
export const fmt = (n: number) => display(n, 3)

export const span = (sec: number, en = false) => {
  const t = tick(sec)
  const rest = (t % 60000) / 1000
  return [
    t >= 60000 ? Math.floor(t / 60000) + (en ? ' min' : ' นาที') : '',
    rest || !t ? fmt(rest) + (en ? ' s' : ' วินาที') : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export const difference = (a: number, b: number) => metres(um(a) - um(b))
export function clock(s: number, withSeconds = true) {
  const t = tick(s) % 86400000
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return (
    two(t / 3600000) +
    ':' +
    two((t / 60000) % 60) +
    (withSeconds
      ? ':' + two((t / 1000) % 60) + (t % 1000 ? '.' + String(t % 1000).padStart(3, '0') : '')
      : '')
  )
}
export function readTime(s: string, allowSeconds = false) {
  // Pressing Enter can submit the site form before the time input blurs.
  const text = allowSeconds ? s.trim() : s.trim().replace(/^(\d{1,2})(\d{2})$/, '$1:$2')
  const parts = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d(?:\.\d{1,3})?))?$/.exec(text)
  if (!parts || Number(parts[1]) > 23 || (!allowSeconds && parts[3])) return NaN
  return +parts[1] * 3600 + +parts[2] * 60 + Number(parts[3] || 0)
}
export const period = (d: Draft) => (readTime(d.end) - readTime(d.start) + 86400) % 86400
export const range = (d: Draft, en = false) =>
  clock(readTime(d.start), false) +
  '–' +
  clock(readTime(d.end), false) +
  (readTime(d.end) < readTime(d.start) ? (en ? ' next day' : ' วันถัดไป') : '')
type Part = { start: number; end: number; count: number }
export type Demand = { count: number; parts: Part[]; times?: number[] }
type Failure = { reason: string }
export type Issues = Partial<Record<keyof Draft, string>>
const limit = 10000

const countLimit = (en: boolean) =>
  en
    ? 'Use a shorter window. Guided entry supports up to 10,000 vehicles including the starting queue.'
    : 'การกรอกทีละขั้นรองรับรถรวมคันที่รออยู่ก่อนเริ่มได้ถึง 10,000 คัน ลองเลือกช่วงเวลาสั้นลง'
const countValid = (value: string) => /^\d+$/.test(value.trim()) && Number.isSafeInteger(+value)
export function decimalValid(value: string, max: number, zero = false) {
  return /^(?:\d+|\d*\.\d{1,3})$/.test(value.trim()) && +value <= max && (zero ? +value >= 0 : +value > 0)
}
const offset = (text: string, d: Draft) => {
  const t = readTime(text, true)
  if (!Number.isFinite(t)) return NaN
  return ((tick(t) - tick(readTime(d.start)) + 86400000) % 86400000) / 1000
}
export function exampleRows(d: Draft, en = false) {
  const start = readTime(d.start)
  const len = period(d)
  const t = (delta: number) => clock(start + delta, delta % 60 !== 0)
  if (d.input === 'times') return [en ? 'Arrival' : 'เวลามาถึง', ...[0, 2, 4, 13, 21, 28].map(t)].join('\n')
  const rows = len % 240 === 0 ? 4 : 1
  return [
    en ? 'Start\tEnd\tCount' : 'เริ่ม\tสิ้นสุด\tจำนวนรถ',
    ...Array.from({ length: rows }, (_, i) =>
      [t((i * len) / rows), t(((i + 1) * len) / rows), 300 / rows].join('\t'),
    ),
  ].join('\n')
}

export function demand(d: Draft, en = false): Demand | Failure {
  const duration = period(d)
  const t = translate(en)
  if (!duration)
    return { reason: t('ตรวจเวลาเริ่มและสิ้นสุดในขั้นแรก', 'Check the start and end times in step one.') }
  if (d.input === 'total') {
    if (!countValid(d.total))
      return {
        reason: t(
          'กรอกจำนวนรถเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป เช่น 300',
          'Enter a whole number of vehicles, for example 300. Enter 0 if none arrived.',
        ),
      }
    if (+d.total > limit) return { reason: countLimit(en) }
    return { count: +d.total, parts: [{ start: 0, end: duration, count: +d.total }] }
  }
  const actual = d.input === 'times'
  const raw = d[d.input].trim()
  if (!raw)
    return {
      reason: actual
        ? t('วางเวลาอย่างน้อยหนึ่งคัน เช่น 07:00:05', 'Paste at least one arrival, for example 07:00:05.')
        : t(
            'วางตาราง 3 คอลัมน์ เริ่ม สิ้นสุด และจำนวนรถ',
            'Paste three columns with start time, end time and vehicle count.',
          ),
    }
  if (raw.length > 500000)
    return {
      reason: t(
        'ตารางยาวเกิน 500,000 ตัวอักษร ลองเลือกช่วงเวลาสั้นลง',
        'Paste up to 500,000 characters or choose a shorter time window.',
      ),
    }
  const rows = raw.split(/\r?\n/).map((r) =>
    r
      .trim()
      .split(/[\t,;]/.test(r) ? /[\t,;]/ : / +/)
      .map((x) => x.trim()),
  )
  const parts: Part[] = [],
    times: number[] = []
  const header = rows[0]
  const hasHeader = /[a-zก-๙]/i.test(header[0])
  let from = 0,
    to = 1,
    amount = 2
  if (hasHeader && !actual) {
    from = header.findIndex((h) => /^(เริ่ม|เริ่มต้น|เวลาเริ่ม|start)$/i.test(h))
    to = header.findIndex((h) => /^(สิ้นสุด|จบ|เวลาสิ้นสุด|end)$/i.test(h))
    amount = header.findIndex((h) => /^(จำนวนรถ|จำนวน|รถ|คัน|count_veh|count|จำนวนรถ\s*\(คัน\))$/i.test(h))
    if (amount < 0)
      return {
        reason: t(
          'ไม่พบยอดรถ ใช้ชื่อ “จำนวนรถ” สำหรับคอลัมน์จำนวนคันในแต่ละช่วง',
          'Name the column with the number of vehicles in each interval “Count”.',
        ),
      }
    if (from < 0 || to < 0 || header.length !== 3)
      return {
        reason: t(
          'ใช้ 3 คอลัมน์ “เริ่ม” “สิ้นสุด” และ “จำนวนรถ” ของประตูนี้เท่านั้น',
          'Use just three columns for this gate, named “Start”, “End” and “Count”.',
        ),
      }
  }
  if (
    hasHeader &&
    actual &&
    (header.length !== 1 || !/^(เวลามาถึง|เวลาเข้า|เวลา|arrival|time)$/i.test(header[0]))
  )
    return {
      reason: t(
        'ใช้คอลัมน์เดียวชื่อ “เวลา” หรือวางเวลาโดยไม่มีหัวตาราง',
        'Use a single column named “Arrival” or paste times without a header.',
      ),
    }
  let count = 0,
    last = 0
  for (let i = Number(hasHeader); i < rows.length; i++) {
    const cells = rows[i]
    const row = t('แถวที่ ' + (i + 1) + ' ', 'Row ' + (i + 1) + ' · ')
    if (actual) {
      const time = offset(cells[0], d)
      if (cells.length !== 1 || !Number.isFinite(time))
        return {
          reason:
            row + t('ใช้เวลาแบบ 07:00:05 หนึ่งคันต่อบรรทัด', 'Use a time like 07:00:05, one vehicle per row.'),
        }
      if (time >= duration)
        return {
          reason:
            row +
            t(
              'อยู่นอกช่วง ' + range(d) + ' ให้นับถึงก่อนเวลาสิ้นสุด',
              'Enter a time within ' + range(d, true) + ', excluding the end.',
            ),
        }
      if (time < last)
        return {
          reason:
            row +
            t('มาก่อนแถวที่แล้ว เรียงจากเวลาแรกไปเวลาสุดท้าย', 'Sort the arrival times from earliest to latest.'),
        }
      last = time
      times.push(time)
      count++
    } else {
      if (cells.length !== 3)
        return {
          reason:
            row +
            t(
              'ต้องมีเวลาเริ่ม เวลาสิ้นสุด และจำนวนรถ แยกด้วยแท็บหรือจุลภาค',
              'Separate start, end and count with tabs or commas.',
            ),
        }
      const start = offset(cells[from], d),
        end = offset(cells[to], d)
      if (!Number.isFinite(start) || !Number.isFinite(end))
        return { reason: row + t('ใช้เวลาแบบ 07:00 หรือ 07:00:00', 'Use times like 07:00 or 07:00:00.') }
      if (start !== last) {
        const expected = clock(readTime(d.start) + last)
        return {
          reason:
            row +
            t(
              'ควรเริ่มที่ ' + expected + ' ให้ทุกช่วงต่อกันพอดี',
              'Start at ' + expected + ' so the intervals have no gaps or overlaps.',
            ),
        }
      }
      if (end <= start || end > duration)
        return {
          reason:
            row +
            t(
              'ต้องสิ้นสุดหลังเวลาเริ่มและอยู่ในช่วง ' + range(d),
              'End after the start, within ' + range(d, true) + '.',
            ),
        }
      if (!countValid(cells[amount]))
        return {
          reason:
            row +
            t('กรอกจำนวนรถเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป', 'Enter a vehicle count as a whole number, zero or more.'),
        }
      const n = +cells[amount]
      parts.push({ start, end, count: n })
      count += n
      last = end
    }
    if (count > limit) return { reason: countLimit(en) }
  }
  if (actual)
    return count
      ? { count, times, parts }
      : { reason: t('ใส่เวลามาถึงอย่างน้อยหนึ่งคันใต้หัวตาราง', 'Add at least one arrival below the header.') }
  if (last !== duration)
    return {
      reason: t(
        'ตารางต้องครอบคลุมถึง ' + d.end + ' หรือแก้ช่วงเวลาที่ขั้นแรก',
        'Cover the full window up to ' + d.end + ' or edit the times in step one.',
      ),
    }
  return { count, parts }
}

export function patternNeeded(v: Demand) {
  return v.parts.some((p) => p.count > 1)
}

export function problemAt(d: Draft, step: number, en = false): Issues {
  const t = translate(en)
  const errors: Issues = {}
  if (step === 0) {
    if (!d.gate.trim() || d.gate.trim().length > 256)
      errors.gate = t(
        'ใส่ชื่อจุดที่ตรวจไม่เกิน 256 ตัวอักษร เช่น ประตู A',
        'Enter a gate name up to 256 characters, for example Gate A.',
      )
    if (!Number.isFinite(readTime(d.start)))
      errors.start = t('ใช้เวลา 24 ชั่วโมง เช่น 07:00', 'Use a 24-hour time, for example 07:00.')
    if (!Number.isFinite(readTime(d.end)))
      errors.end = t('ใช้เวลา 24 ชั่วโมง เช่น 08:00', 'Use a 24-hour time, for example 08:00.')
    else if (period(d) === 0)
      errors.end = t(
        'เลือกเวลาสิ้นสุดต่างจากเวลาเริ่ม ช่วงที่ตรวจต้องสั้นกว่า 24 ชั่วโมง',
        'Choose a different end time. The time window must be shorter than 24 hours.',
      )
  }
  if (step === 1 || step === 2) {
    const value = demand(d, en)
    if ('reason' in value) errors[d.input] = value.reason
    else if (!value.count && !d.zero)
      errors.zero = t(
        'ยืนยันว่าไม่มีรถมาเพิ่มในช่วงนี้ หรือแก้จำนวนรถ',
        'Confirm that no vehicles arrived or change the vehicle count.',
      )
    else if (step === 2 && patternNeeded(value)) {
      if (!d.pattern)
        errors.pattern = t(
          'เลือกจังหวะที่ใกล้เคียง หรือเลือก “ยังไม่แน่ใจ” เพื่อดูสามแบบ',
          'Choose the closest pattern or select “Not sure” to compare three patterns.',
        )
      if (d.pattern === 'group') {
        if (!countValid(d.size) || +d.size < 2 || +d.size > limit)
          errors.size = t('กรอกจำนวนเต็มตั้งแต่ 2 ถึง 10,000 คัน', 'Enter a whole number from 2 to 10,000.')
        if (!decimalValid(d.gap, 3600, true))
          errors.gap = t(
            'ใส่จำนวนวินาทีตั้งแต่ 0 ถึง 3,600 ใช้ทศนิยมได้ 3 ตำแหน่ง',
            'Enter 0 to 3,600 seconds with up to 3 decimal places.',
          )
        else if (!errors.size) {
          const tight = value.parts
            .filter((p) => p.count > 1)
            .reduce((a, b) => ((a.end - a.start) / a.count < (b.end - b.start) / b.count ? a : b))
          const maxGap = Math.floor((tick(tight.end) - tick(tight.start)) / tight.count)
          if (tick(+d.gap) > maxGap) {
            const base = readTime(d.start)
            const interval = clock(base + tight.start) + '–' + clock(base + tight.end)
            const max = fmt(seconds(maxGap))
            errors.gap = t(
              'ช่วง ' +
                interval +
                ' มีรถ ' +
                fmt(tight.count) +
                ' คัน ให้ลดระยะห่างเหลือไม่เกิน ' +
                max +
                ' วินาที หรือตรวจยอดรถ',
              interval +
                ' has ' +
                fmt(tight.count) +
                ' vehicles. Use a gap of at most ' +
                max +
                ' s or review the count.',
            )
          }
        }
      }
    }
  }
  if (step === 3) {
    if (!Number.isInteger(d.lanes) || d.lanes < 1 || d.lanes > 4)
      errors.lanes = t('เลือก 1 ถึง 4 ช่อง', 'Choose 1 to 4 lanes.')
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(d.service.trim()) || !validService(+d.service))
      errors.service =
        d.serviceUnit === 'hourly'
          ? t(
              'ใส่จำนวนรถที่ผ่านได้ต่อช่องในหนึ่งชั่วโมง เช่น 450 คัน',
              'Enter the hourly capacity of one lane, for example 450 vehicles.',
            )
          : t(
              'ใส่เวลาต่อคันตั้งแต่ 0.001 ถึง 604,800 วินาที เช่น 8',
              'Enter 0.001 to 604,800 seconds per vehicle, for example 8.',
            )
    if (!decimalValid(d.storage, 100000, true))
      errors.storage = t('ใส่ระยะตั้งแต่ 0 ถึง 100,000 เมตร เช่น 30', 'Enter 0 to 100,000 metres, for example 30.')
    if (!decimalValid(d.pitch, 1000))
      errors.pitch = t(
        'ใส่ระยะต่อคันมากกว่า 0 ถึง 1,000 เมตร เช่น 6',
        'Enter more than 0 and up to 1,000 metres per vehicle, for example 6.',
      )
    const v = demand(d, en)
    if (!countValid(d.initial))
      errors.initial = t(
        'ใส่จำนวนรถที่รออยู่แล้วเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป',
        'Enter the starting queue as a whole number, zero or more.',
      )
    else if (+d.initial + ('count' in v ? v.count : 0) > limit) errors.initial = countLimit(en)
  }
  return errors
}
export function groupValues(d: Draft, v: Demand) {
  if (d.pattern !== 'unsure') return { size: +d.size, gap: +d.gap }
  const gap = Math.min(
    2000,
    ...v.parts
      .filter((p) => p.count > 1)
      .map((p) => Math.floor((tick(p.end) - tick(p.start)) / (2 * p.count))),
  )
  return { size: 10, gap: seconds(gap) }
}
export const unsureModes = ['even', 'group', 'fixed'] as const
export type Mode = (typeof unsureModes)[number] | 'times'
export function patternName(mode: Mode, en: boolean) {
  const t = translate(en)
  return {
    even: t('มาสม่ำเสมอ', 'Even'),
    group: t('มาเป็นกลุ่ม', 'Groups'),
    fixed: t('สุ่มเวลาเข้า', 'Random arrivals'),
    times: t('ตามเวลารายคัน', 'Recorded times'),
  }[mode]
}
export function modes(d: Draft, v: Demand): Mode[] {
  if (v.times) return ['times']
  if (!patternNeeded(v)) return ['even']
  if (d.pattern === 'unsure') return [...unsureModes]
  return [d.pattern === 'group' ? 'group' : 'even']
}

export function describe(d: Draft, v: Demand, mode: Mode, en = false) {
  const t = translate(en)
  if (mode === 'times') return t('ใช้เวลาที่กรอกทุกคัน', 'Use each recorded arrival time')
  if (!v.count) return t('ไม่มีรถมาเพิ่ม', 'No new arrivals')
  if (!patternNeeded(v)) return t('ให้รถมาที่ต้นช่วงที่นับได้ 1 คัน', 'Place each arrival at the start of its interval')
  if (mode === 'fixed')
    return t('สุ่มเวลาเข้าโดยคงยอดรถของแต่ละช่วง', 'Random arrival times with the recorded count in each interval')
  if (mode === 'even') {
    if (v.parts.length > 1) return t('กระจายรถห่างเท่า ๆ กันในแต่ละช่วง', 'Space vehicles evenly in each interval')
    const spacing = fmt(period(d) / v.count)
    return t('รถมาทุก ' + spacing + ' วินาที', 'One vehicle every ' + spacing + ' s')
  }
  const { size, gap } = groupValues(d, v)
  const periodSeconds = fmt((size * period(d)) / v.count)
  const cycle =
    v.parts.length === 1 && v.count > size
      ? t(' เริ่มกลุ่มใหม่ทุก ' + periodSeconds + ' วินาที', ', a new group every ' + periodSeconds + ' s')
      : ''
  return (
    t(
      'กลุ่มละไม่เกิน ' + size + ' คัน ห่างกัน ' + fmt(gap) + ' วินาที',
      'Up to ' + size + ' vehicles per group, ' + fmt(gap) + ' s apart',
    ) + cycle
  )
}
// Construct exact-count schedules per period. A final short group stays in its own period.
export function arrivalTimes(d: Draft, v: Demand, mode: Exclude<Mode, 'fixed'>) {
  if (v.times) return v.times
  const times: number[] = []
  const { size, gap } = groupValues(d, v)
  for (const p of v.parts) {
    const start = tick(p.start),
      end = tick(p.end)
    for (let i = 0; i < p.count; i++) {
      const within = mode === 'group' ? i % size : 0
      const t = start + Math.round(((i - within) * (end - start)) / p.count) + within * tick(gap)
      times.push(seconds(Math.min(end - 1, t)))
    }
  }
  return times
}
