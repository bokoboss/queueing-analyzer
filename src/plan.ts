import type { DesInput, HistoryRow, Vehicle } from './des/types'
import { display } from './trace'
import { um, metres } from './des/scheduler'

type C = CanvasRenderingContext2D
function rect(c: C, x: number, y: number, w: number, h: number, r: number, color: string | CanvasGradient) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
function line(
  c: C,
  x: number,
  y: number,
  X: number,
  Y: number,
  color: string,
  dash: number[] = [],
  width = 1,
) {
  c.strokeStyle = color
  c.lineWidth = width
  c.setLineDash(dash)
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(X, Y)
  c.stroke()
  c.setLineDash([])
}

// Plan view, traffic moves to the right. The island and card reader are
// upstream of the pivot. These symbols do not move the storage datum.
function barrier(
  c: C,
  stop: number,
  y: number,
  height: number,
  ppm: number,
  narrow: boolean,
  raised: boolean,
) {
  const u = narrow ? 0.68 : 1
  const pivot = stop + (narrow ? 14 : 31)
  const reader = stop - Math.min(56 * u, Math.max(16 * u, 1.6 * ppm))
  const left = reader - 19 * u
  const width = pivot + 14 * u - left
  const edge = y + height
  rect(c, left + u, edge - 8 * u, width, 20 * u, 10 * u, '#273e4238')
  rect(c, left, edge - 10 * u, width, 20 * u, 10 * u, '#7f898c')
  rect(c, left + 2 * u, edge - 8 * u, width - 4 * u, 16 * u, 8 * u, '#adb6b5')
  // The card slot faces the approaching driver's window.
  rect(c, reader - 10 * u, edge - 13 * u, 20 * u, 19 * u, 3 * u, '#394b4c')
  rect(c, reader - 9 * u, edge - 14 * u, 18 * u, 16 * u, 2 * u, '#e7ad4f')
  rect(c, reader - 6 * u, edge - 11 * u, 12 * u, 4 * u, u, '#253939')
  rect(c, reader - 4 * u, edge - 5 * u, 8 * u, 2 * u, u, '#fff6df')
  // A lifting arm foreshortens in plan instead of swinging along the lane.
  const tip = raised ? edge - 14 * u : y + 12 * u
  line(c, pivot + 3 * u, edge, pivot + 3 * u, tip + 2 * u, '#30413d33', [], 8 * u)
  line(c, pivot, edge, pivot, tip, '#fffefa', [], 8 * u)
  line(c, pivot, edge, pivot, tip, '#e4674c', [10 * u, 9 * u], 8 * u)
  rect(c, pivot - 10 * u, edge - 9 * u, 20 * u, 17 * u, 3 * u, '#1d3134')
  rect(c, pivot - 4 * u, edge - 5 * u, 8 * u, 8 * u, 4 * u, raised ? '#8acc8a' : '#fa7853')
  return pivot
}

function car(
  c: C,
  x: number,
  y: number,
  length: number,
  height: number,
  shade: string,
  large: boolean,
  id: string,
) {
  const h = Math.min(height, length * (large ? 0.39 : 0.52)),
    w = length
  if (w < 3) {
    c.fillStyle = shade
    c.fillRect(x, y - height * 0.25, w, height * 0.5)
    return
  }
  c.save()
  c.translate(x, y - h / 2)
  const paint = c.createLinearGradient(0, 0, 0, h)
  paint.addColorStop(0, '#fffefa')
  paint.addColorStop(0.21, shade)
  paint.addColorStop(0.75, shade)
  paint.addColorStop(1, '#35423f')
  rect(c, 0, h * 0.14, w, h, h * 0.33, '#303b3d99')
  rect(c, 0, 0, w, h, h * 0.31, paint)
  rect(c, w * 0.1, h * 0.09, w * 0.65, h * 0.83, h * 0.28, '#192b30')
  rect(c, w * 0.23, h * 0.15, w * 0.39, h * 0.69, h * 0.1, paint)
  if (large) rect(c, w * 0.06, h * 0.02, w * 0.56, h * 0.96, h * 0.07, '#f3eede')
  for (const a of [0.16, 0.64]) {
    rect(c, 2, h * a, w * 0.038, h * 0.21, 1, '#eb553b')
    rect(c, w * 0.945, h * a, w * 0.033, h * 0.21, 1, '#ffffed')
    line(c, w * 0.66, h * (a + 0.1), w * 0.6, a < 0.5 ? 0 : h, shade, [], Math.max(1, h * 0.1))
  }
  if (id && w > 42 && h > 17) {
    c.font = 'bold 11px "DM Sans Variable"'
    c.fillStyle = '#132d26'
    c.textAlign = 'center'
    c.fillText(id, w * 0.42, h * 0.62, w * 0.5)
  }
  c.restore()
}
export function vehiclesAt(row: HistoryRow, vehicles: Vehicle[], d: DesInput) {
  const lanes = new Map(row.lanes.map((l) => [l.lane, [] as Vehicle[]]))
  for (const v of vehicles) {
    if (v.arrival > row.time) break
    if (v.status === 'rejected' || (v.departure != null && v.departure <= row.time)) continue
    const waiting = v.start == null || v.start > row.time
    const lane = waiting && d.queue === 'shared' ? (d.lanes === 1 ? 1 : 0) : (v.lane ?? 0)
    const list = lanes.get(lane)
    if (list) {
      if (waiting) list.push(v)
      else list.unshift(v)
    }
  }
  return lanes
}
export function paint(
  canvas: HTMLCanvasElement,
  row: HistoryRow,
  lanes: Map<number, Vehicle[]>,
  d: DesInput,
  gate: string,
  peak: number,
  en: boolean,
  zoom: number,
  pan: number,
  move: number,
) {
  const c = canvas.getContext('2d')!,
    W = canvas.clientWidth,
    H = canvas.clientHeight,
    scale = devicePixelRatio || 1
  if (!W || !H) return
  canvas.width = W * scale
  canvas.height = H * scale
  c.scale(scale, scale)
  const narrow = W < 540,
    L = row.lanes.length
  const height = Math.min(narrow ? 84 : 112, (H - (narrow ? 154 : 144)) / L),
    top = Math.max(narrow ? 92 : 85, (H - height * L) / 2 + 14),
    bottom = top + L * height
  // Reserve space beyond the arm for channel labels, including closure states.
  const channelMargin = L > 1 || d.closures.length ? Math.min(0.3 * W, narrow ? 88 : 136) : 0
  const right = Math.min(W * (narrow ? 0.86 : 0.83), W - channelMargin),
    left = W * 0.06
  const span = Math.max(
    1,
    peak,
    d.storage - d.reserve,
    ...row.lanes.map((l) => l.storage),
    ...d.boundaries.map((l) => l.distance),
  )
  const ppm = ((right - left) / span) * zoom
  const at = (m: number) => right + pan - m * ppm
  const label = (
    v: string,
    x: number,
    y: number,
    color = '#334f45',
    align: CanvasTextAlign = 'center',
    max = W,
  ) => {
    c.fillStyle = color
    c.textAlign = align
    c.font = (narrow ? '12' : '14') + 'px "DM Sans Variable","Noto Sans Thai Variable",sans-serif'
    c.fillText(v, x, y, Math.max(1, max))
  }
  c.fillStyle = '#f6f7f1'
  c.fillRect(0, 0, W, H)
  c.fillStyle = '#dcded3'
  for (let i = 7; i < W; i += 14) for (let j = 7; j < H; j += 14) c.fillRect(i, j, 1.5, 1.5)
  if (!narrow)
    for (const [x, y, r] of [
      [15, top - 42, 28],
      [48, top - 52, 18],
      [12, bottom + 37, 21],
      [W - 32, top - 53, 21],
      [W - 10, top - 32, 23],
      [W - 62, bottom + 58, 21],
      [W - 25, bottom + 44, 28],
    ]) {
      if (y < top && y - r < 55) continue
      c.fillStyle = '#435e4512'
      c.beginPath()
      c.arc(x + 3, y + 5, r, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#d3e0c9'
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#90a98a91'
      c.beginPath()
      c.arc(x - 4, y - 2, r * 0.79, 0, Math.PI * 2)
      c.fill()
      c.beginPath()
      c.arc(x + 3, y + 2, r * 0.52, 0, Math.PI * 2)
      c.fill()
    }
  rect(c, 0, top, W, bottom - top, 0, '#d6d9d6')
  line(c, 0, top, W, top, '#a4aea1', [], 2)
  line(c, 0, bottom, W, bottom, '#a4aea1', [], 2)
  const critical = '#ae4828',
    G = at(0)
  line(c, G, top - 31, G, bottom + 14, '#75887b')
  row.lanes.forEach((lane, i) => {
    const y = top + i * height,
      mid = y + height / 2,
      S = at(lane.storage),
      X = at(lane.x)
    if (i > 0) line(c, 0, y, G, y, '#fffefa', [22, 14], 2)
    line(c, 0, mid, W, mid, '#edefeb', [26, 16], 1.2)
    if (lane.excess > 0) {
      c.save()
      c.beginPath()
      c.rect(X, y, S - X, height)
      c.clip()
      for (let x = Math.max(X, 0) - height; x < Math.min(S, W); x += 14)
        line(c, x, y + height, x + 0.7 * height, y, '#c9764e52', [], 3)
      c.restore()
    }
    const cars = lanes.get(lane.lane) ?? []
    let distance =
      lane.lane === 0 && d.queue === 'shared'
        ? um(d.splitDistance)
        : d.geometry === 'actual'
          ? -um(d.overhang)
          : 0
    const pitch = d.geometry === 'pitch'
    for (let j = 0; j < cars.length; j++) {
      const v = cars[j],
        len = metres(um(pitch ? d.pitch : v.length))
      if (j && !pitch) distance += um(v.gap)
      distance += um(len)
      const paintColor =
        distance > um(lane.storage)
          ? '#e58a60'
          : j === 0 && lane.serving
            ? '#417f70'
            : ['#faf9f5', '#afbfbc', '#faf9f5', '#8eafa6'][j % 4]
      const body = pitch ? Math.min(len * 0.93, v.length) : len
      const x = at(metres(distance)) + (len - body) * ppm - Math.min(len * ppm * 0.8, 70) * move
      if (x > W) continue
      if (x + body * ppm < 0) break
      car(
        c,
        x,
        mid,
        body * ppm,
        Math.min(48, height * 0.56),
        paintColor,
        v.length > 6,
        d.classes.length > 1 ? v.classId : '',
      )
    }
    line(c, S, i === 0 ? top - 41 : y, S, y + height + 5, critical, [5, 5], 1.6)
    if (lane.lane) {
      const raised = lane.state === 'open' && lane.serving == null
      const gx = barrier(c, G, y, height, ppm, narrow, raised)
      const arrow = Math.min(1, (W - gx - 6) / 93)
      if (arrow > 0.26) {
        const tip = gx + 93 * arrow
        const weight = Math.max(2, 4 * arrow)
        line(c, gx + 50 * arrow, mid, tip, mid, '#fcfcfa', [], weight)
        for (const sign of [-1, 1])
          line(c, tip, mid, tip - 14 * arrow, mid + sign * 14 * arrow, '#fcfcfa', [], weight)
      }
    }
    if (L > 1 || lane.state !== 'open')
      label(
        (lane.lane
          ? 'L' + lane.lane
          : d.queue !== 'shared'
            ? en
              ? 'Unassigned'
              : 'ยังไม่มีช่อง'
            : en
              ? 'Shared'
              : 'ร่วม') + (lane.state === 'open' ? '' : ' · ' + lane.state),
        W - 7,
        mid - 20,
        '#193f36',
        'right',
        Math.max(24, W - G - (narrow ? 30 : 48)),
      )
  })
  for (const [i, b] of d.boundaries.entries()) {
    const a = at(metres(um(b.distance) - um(d.reserve)))
    line(c, a, top - 6, a, bottom, '#875d23', [2, 3], 1.25)
    label(b.name, a, bottom + 42 + 16 * (i % 2), '#835923', 'center', 100)
  }
  const primary = row.lanes.reduce((a, b) =>
      b.excess > a.excess || (b.excess === a.excess && b.x > a.x) ? b : a,
    ),
    s = at(primary.storage),
    x = at(primary.x)
  const dim = (a: number, b: number, v: string, clr: string) => {
    if (b <= a) return
    line(c, a, top - 19, b, top - 19, '#90a396')
    for (const pos of [a, b]) line(c, pos, top - 25, pos, top - 13, '#90a396')
    if (b - a > 22) label(v, (a + b) / 2, top - 28, clr, 'center', b - a - 4)
  }
  dim(s, G, (narrow ? '' : en ? 'Storage ' : 'ระยะสะสมรถ ') + display(primary.storage) + ' m', '#155944')
  if (primary.excess)
    dim(x, s, (narrow ? '+' : en ? 'Excess ' : 'เกินพื้นที่ ') + display(primary.excess) + ' m', critical)
  if (!narrow) label('GATE ' + gate, G + 28, top - 28, '#315648', 'left', W - G - 32)
  let step = pitchStep(d, span)
  while (step * ppm < 44) step *= 2
  for (let i = 0; i <= span + Math.abs(pan / ppm) && at(i) > -30; i += step) {
    line(c, at(i), bottom + 6, at(i), bottom + 11, '#819386')
    if (at(i) > 12 && at(i) < W - 10) label(display(i) + ' m', at(i), bottom + 28)
  }
}
function pitchStep(d: DesInput, span: number) {
  return d.geometry === 'pitch' ? d.pitch : Math.max(1, Math.round(span / 9))
}
