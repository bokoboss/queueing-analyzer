import { display } from '../trace'
import { seconds, tick } from '../des/clock'
import { scenarioOf, type ReportContext } from './types'
import face from './fonts/Regular.ttf?inline'
import ofl from './fonts/OFL.txt?raw'

const xml = (s: unknown) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replace(/[\u0000-\u001F]/g, ' ')
const px = (n: number) => Number(n.toFixed(3))
const forest = '#166550',
  brick = '#AC482C',
  ink = '#193F36',
  muted = '#576A63',
  grid = '#DCDED4'
const x0 = 80,
  x1 = 1040,
  y0 = 68,
  y1 = 261

/** Coordinates are projections of the ledger, never animation samples or an analytical estimate of a peak. */
export function chartSvg(ctx: ReportContext) {
  const { run, en } = ctx
  const { des: d, quick: q } = run
  const s = scenarioOf(ctx)
  const t = (th: string, eng: string) => (en ? eng : th)
  const parts: string[] = []
  const label = (x: number, y: number, v: string, align = 'start', color = muted, size = 16) =>
    parts.push(
      '<text x="' +
        px(x) +
        '" y="' +
        px(y) +
        '" text-anchor="' +
        align +
        '" fill="' +
        color +
        '" font-size="' +
        size +
        '">' +
        xml(v) +
        '</text>',
    )
  const line = (x: number, y: number, a: number, b: number, stroke: string, dash = '') =>
    parts.push(
      '<path d="M' +
        px(x) +
        ' ' +
        px(y) +
        'L' +
        px(a) +
        ' ' +
        px(b) +
        '" fill="none" stroke="' +
        stroke +
        '" stroke-width="1.5" ' +
        (dash ? 'stroke-dasharray="' + dash + '"' : '') +
        '/>',
    )
  function axis(max: number, marks = 4) {
    const top = Math.max(max, 0.001)
    const y = (n: number) => px(y1 - ((y1 - y0) * n) / top)
    for (let i = 0; i <= marks; i++) {
      const n = (i * top) / marks
      line(x0, y(n), x1, y(n), grid)
      label(x0 - 12, y(n) + 5, display(n, 2), 'end', muted, 14)
    }
    return y
  }
  let title = ''
  if (d) {
    const m = d.metrics
    const duration = seconds(tick(s.des.duration))
    const cycle = seconds(tick(s.des.arrival.cycle))
    // A cropped first cycle must not hide a later peak, offset platoon or longer overrun.
    const end =
      s.des.arrival.kind === 'platoon' &&
      s.des.arrival.offset === 0 &&
      !s.des.closures.length &&
      !s.des.arrival.backgroundRate &&
      !d.statistics.random &&
      (m.peakTime ?? 0) < cycle &&
      (m.spill.first == null || m.spill.first < cycle)
        ? Math.min(duration, cycle)
        : duration
    const states = d.history.filter((r) => r.time >= 0 && r.time < end && r.end > r.time)
    const x = (time: number) => px(x0 + ((x1 - x0) * time) / end)
    const max = states.reduce((a, r) => Math.max(a, r.x), m.storage)
    const y = axis(max || 1)
    title =
      t('ระยะครอบครอง (เมตร)', 'Occupied length (m)') +
      '   ·   0–' +
      display(end) +
      ' s   ·   ' +
      t('รอบที่ ', 'Run ') +
      d.replication
    for (let i = 0; i <= 8; i++) label(x((end * i) / 8), y1 + 24, display((end * i) / 8, 2), 'middle')
    let path = ''
    for (const row of states)
      path += (path ? 'V' + y(row.x) : 'M' + x(row.time) + ' ' + y(row.x)) + 'H' + x(Math.min(end, row.end))
    if (path) {
      parts.push('<path d="' + path + 'V' + y1 + 'H' + x0 + 'Z" fill="' + forest + '" fill-opacity=".08"/>')
      parts.push('<path d="' + path + '" fill="none" stroke="' + forest + '" stroke-width="3"/>')
    }
    if (!s.des.laneSpecs.some((l) => l.storage != null)) {
      if (path && max > m.storage) {
        parts.push(
          '<clipPath id="over"><rect x="' +
            x0 +
            '" y="' +
            (y0 - 2) +
            '" width="' +
            (x1 - x0) +
            '" height="' +
            Math.max(0, y(m.storage) - y0 + 1) +
            '"/></clipPath><path d="' +
            path +
            '" fill="none" stroke="' +
            brick +
            '" stroke-width="3.5" clip-path="url(#over)"/>',
        )
      }
      line(x0, y(m.storage), x1, y(m.storage), brick, '8 6')
      label(x1, 34, t('แนวจำกัด ', 'Boundary ') + display(m.storage) + ' m', 'end', brick, 17)
    } else label(x1, 34, t('แนวจำกัดแยกรายช่อง', 'Lane-specific boundaries'), 'end', brick, 17)
    label(x1, 324, t('เวลาจากจุดเริ่มวัด (วินาที)', 'Time since measurement start (s)'), 'end')
  } else if (q) {
    const probability = !!q.pn.length
    title =
      q.model +
      '   ·   ' +
      (probability
        ? t('การแจกแจงจำนวนในระบบ P(N)', 'System occupancy P(N)')
        : t('อัตราเข้าและกำลังบริการ', 'Demand and service capacity')) +
      '   ·   ' +
      q.scope
    const rows: [string, number][] = probability
      ? q.pn.map((v, i) => [String(i), v])
      : [
          ['λ', q.lambda],
          ['cμ', q.capacity],
        ]
    if (probability && q.tail !== null) rows.push(['>' + String(q.pn.length - 1), q.tail])
    const y = axis(probability ? 1 : Math.max(1, q.capacity, q.lambda))
    const slot = (x1 - x0) / rows.length,
      width = Math.min(100, slot * 0.65)
    for (const [i, [name, n]] of rows.entries()) {
      const mid = x0 + slot * (i + 0.5)
      parts.push(
        '<rect x="' +
          px(mid - width / 2) +
          '" y="' +
          y(n) +
          '" width="' +
          px(width) +
          '" height="' +
          px(y1 - y(n)) +
          '" fill="' +
          (name.startsWith('>') ? '#916B30' : forest) +
          '"/>',
      )
      label(mid, y1 + 24, name, 'middle')
      if (rows.length <= 4) label(mid, y(n) - 7, display(n), 'middle', ink)
    }
    label(x1, 324, probability ? 'N (' + s.quick.unit + ')' : s.quick.unit + '/h', 'end')
  }
  label(x0, 34, title, 'start', ink, 20)
  label(x0, 324, 'Queueing Analyzer ' + run.engineVersion + '   /   ' + run.runId, 'start', muted, 14)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="352" viewBox="0 0 1100 352" role="img">' +
    '<title>' +
    xml(title) +
    '</title><metadata>' +
    xml(ofl) +
    '</metadata><style>@font-face{font-family:QAReport;src:url("' +
    face +
    '")}text{font-family:QAReport,"Noto Sans Thai",Tahoma,sans-serif}</style>' +
    '<rect width="1100" height="352" fill="white"/>' +
    parts.join('') +
    '</svg>'
  )
}

export async function png(ctx: ReportContext): Promise<Blob> {
  const image = new Image()
  const uri = URL.createObjectURL(new Blob([chartSvg(ctx)], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    image.src = uri
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 2750
    canvas.height = 880
    const g = canvas.getContext('2d')
    if (!g) throw Error('CANVAS_UNAVAILABLE')
    g.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((v) => (v ? resolve(v) : reject(Error('PNG_FAILED'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(uri)
  }
}

export async function chartDataUrl(ctx: ReportContext) {
  const blob = await png(ctx)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
