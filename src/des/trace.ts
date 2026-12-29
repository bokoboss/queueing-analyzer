import { step, type TraceStep } from '../trace'
import type { Ledger } from './engine'
import { dt } from './metrics'
import { seconds, tick } from './arrivals'
import { metres, um } from './scheduler'
import { RNG_NAME, seedFor, serviceMoments, streams } from './random'
import { bootstrapSize, z95 } from './statistics'
import type { DesInput, DesResult, HistoryRow, Percentiles, Spill } from './types'

const wilsonRef = 'NIST/SEMATECH §7.2.4.1 https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm'
const bootstrapRef = 'NIST/SEMATECH §1.3.3.4 https://www.itl.nist.gov/div898/handbook/eda/section3/eda334.htm'
const model = 'QA2 DES v2.0 · docs/DES.md'
const rankFormula = '\\min\\{x:\\sum_{i:x_i\\le x}w_i\\ge p\\sum_iw_i\\}'

/** Generated lazily for the selected settled state, including drainage events. */
export function snapshotStep(d: DesInput, r: DesResult, row: HistoryRow): TraceStep {
  const lane = row.lanes.find((l) => l.x === row.x)!
  const n = lane.q + Number(lane.serving != null)
  const trunk = lane.lane === 0 && d.queue === 'shared'
  const offset = !n
    ? 0
    : trunk
      ? metres(um(d.splitDistance))
      : d.geometry === 'actual'
        ? -metres(um(d.overhang))
        : 0
  const initial = row.time < 0 ? d.initial.length + d.initialQueue : r.metrics.initial
  const active = r.vehicles
    .filter((v) => {
      if (v.status === 'rejected' || v.arrival > row.time || (v.departure != null && v.departure <= row.time))
        return false
      const waiting = v.start == null || v.start > row.time
      return (d.queue === 'shared' && waiting ? (d.lanes > 1 ? 0 : 1) : (v.lane ?? 0)) === lane.lane
    })
    .sort((a, b) => Number(b.id === lane.serving) - Number(a.id === lane.serving))
  const lengths = metres(active.reduce((s, v) => s + um(v.length), 0))
  const gaps = metres(active.slice(1).reduce((s, v) => s + um(v.gap), 0))
  const pitch = d.geometry === 'pitch'
  const appliedPitch = metres(um(d.pitch))
  const equation = pitch ? 'n_j p + o_j' : '\\sum_v l_v+\\sum_{v=2}^{n_j}g_v+o_j'
  const laneValue = pitch ? n + ' × ' + appliedPitch : lengths + ' + ' + gaps
  const events = r.events.filter((e) => e.time === row.time)
  const ids =
    events.length > 12
      ? ['E' + events[0].id + '…E' + events[events.length - 1].id]
      : events.map((e) => 'E' + e.id)
  return step(
    r.runId,
    'snapshot',
    'm',
    row.x,
    'N=N_0+A-D-R=Q+B,\\qquad X=\\max_j\\left(' + equation + '\\right)',
    't = ' +
      row.time +
      ' s · N = ' +
      initial +
      ' + ' +
      row.arrivals +
      ' − ' +
      row.departures +
      ' − ' +
      row.rejected +
      ' = ' +
      row.q +
      ' + ' +
      row.busy +
      ' · X = ' +
      laneValue +
      ' + (' +
      offset +
      ')',
    'สถานะและระยะครอบครอง ณ เหตุการณ์',
    'Settled state and occupied length',
    {
      scope: 'DES · R' + r.replication + ' · t=' + row.time + ' s · lane ' + lane.lane,
      sourceRefs: [model],
      dependencies: ['storage', 'duration'],
      eventRefs: ['History@' + row.time + 's', ...ids, ...active.slice(0, 10).map((v) => 'V' + v.id)],
      operands: {
        t: row.time,
        end: row.end,
        initial,
        arrivals: row.arrivals,
        departures: row.departures,
        rejected: row.rejected,
        waiting: row.q,
        serving: row.busy,
        N: row.n,
        lane: lane.lane,
        laneCount: n,
        offset,
        ...(pitch ? { pitch: appliedPitch } : { lengths, gaps }),
        laneStorage: lane.storage,
        laneExcess: lane.excess,
        maximumExcess: row.excess,
      },
      noteTh: 'สถานะหลังจัดการเหตุการณ์ทั้งหมด ระยะสูงสุดใช้แนวที่ยาวที่สุด ส่วนเกินใช้ค่าสูงสุดจากการเทียบกับพื้นที่ของแต่ละแนว',
      noteEn:
        'After settling simultaneous events, the longest path gives X. Maximum excess uses each path’s own storage.',
    },
  )
}

export function desTrace(d: DesInput, r: DesResult, nominal: Ledger['nominal']): TraceStep[] {
  const { metrics: m, statistics: stats, runId } = r
  const trace: TraceStep[] = []
  const T = d.duration
  const scope = 'DES · R' + r.replication + ' · [0,' + T + ') s'
  const rows = r.history.filter((x) => x.time >= 0 && x.time < T && x.end > x.time)
  const peak = rows.find((x) => x.time === m.peakTime)!
  const last = rows[rows.length - 1]
  const vehicles = r.vehicles.filter((v) => !v.initial && v.arrival >= 0 && v.arrival < T)
  const admitted = vehicles.filter((v) => v.status !== 'rejected')
  const sample = admitted.filter((v) => v.wait != null)
  const ref = (x: HistoryRow) => 'History@' + x.time + 's'
  const peakRefs = [
    ref(peak),
    ...r.events
      .filter((e) => e.time === peak.time)
      .slice(0, 6)
      .map((e) => 'E' + e.id),
  ]
  const history = ['History[0,' + T + ')']
  const records = ['Vehicles[0,' + T + ')']
  const runs = ['Replications[1,' + stats.runs + ']']
  const add = (
    id: string,
    th: string,
    en: string,
    raw: number | null,
    unit: string,
    expression: string,
    substitution: string,
    options: Partial<TraceStep> = {},
  ) => {
    trace.push(
      step(runId, id, unit, raw, expression, substitution, th, en, {
        scope,
        sourceRefs: [model],
        eventRefs: history,
        ...options,
      }),
    )
  }
  const ratio = (a: number | null, b: number | null) => (a != null && b ? a + ' ÷ ' + b : 'N/A')
  const sum = (fn: (x: HistoryRow) => number) => seconds(rows.reduce((acc, x) => acc + dt(x) * fn(x), 0))
  const arrival = d.arrival
  const moments = serviceMoments(d.service)
  add(
    'duration',
    'ช่วงที่วัดผล',
    'Measurement window',
    T,
    's',
    'T=\\sum_i\\Delta t_i',
    rows.length + ' intervals · ' + tick(T) + ' ms ÷ 1000',
    {
      operands: { warmup: d.warmup, drain: d.drain, intervals: rows.length, T },
      noteTh: 'วัดหลังรถออก ปรับสถานะช่อง จัดรถเดิม แล้วรับรถใหม่ ณ เวลาเดียวกัน คงสถานะถึงเหตุการณ์ถัดไป',
      noteEn:
        'Settle departures, channel changes, old queue and new arrivals at each tick. Keep the resulting state until the next tick.',
    },
  )
  add(
    'initial',
    'รถตั้งต้นเมื่อเริ่มวัด',
    'Vehicles at measurement start',
    m.initial,
    'veh',
    'N(0^-)=N_{init}+A_{pre}-D_{pre}-R_{pre}',
    [
      d.initial.length + d.initialQueue,
      r.vehicles.filter((v) => !v.initial && v.arrival < 0).length,
      r.vehicles.filter((v) => v.departure != null && v.departure < 0).length,
      r.vehicles.filter((v) => v.arrival < 0 && v.status === 'rejected').length,
    ]
      .map((n, i) => (i === 1 ? ' + ' : i > 1 ? ' − ' : '') + n)
      .join(''),
    { eventRefs: ['Vehicles · pre-period'] },
  )
  const grouped = arrival.kind === 'platoon'
  add(
    'arrivals',
    'รถที่มาถึง',
    'Arrivals',
    m.arrivals,
    'veh',
    grouped
      ? 'a_{ij}=a_0+iC+jh,\\quad A=\\sum_v\\mathbf{1}_{0\\le a_v<T}'
      : 'A=\\sum_v\\mathbf{1}_{0\\le a_v<T}',
    (grouped
      ? 'aᵢⱼ = ' +
        seconds(tick(arrival.offset)) +
        ' + ' +
        seconds(tick(arrival.cycle)) +
        'i + ' +
        seconds(tick(arrival.spacing)) +
        'j · j=0…' +
        (arrival.group - 1) +
        ' + background ' +
        arrival.backgroundRate +
        ' veh/h'
      : arrival.kind) +
      ' · n[0,' +
      T +
      ') = ' +
      m.arrivals,
    {
      dependencies: ['duration'],
      eventRefs: records,
      operands: { arrival: arrival.kind, T, seed: m.seed, count: vehicles.length },
      noteTh:
        'รวมรถที่ถูกปฏิเสธ แยกรถตั้งต้นและช่วงก่อนเริ่มวัด' +
        (arrival.kind === 'profile' ? ' แถวอัตราคงที่ที่ต่อเนื่องกันใช้ยอดสะสมข้ามช่วงเวลา' : ''),
      noteEn:
        'Includes rejected arrivals. Excludes initial and warm-up vehicles.' +
        (arrival.kind === 'profile' ? ' Adjacent constant-rate rows share one cumulative demand clock.' : ''),
    },
  )
  add(
    'departures',
    'รถที่ออกในช่วงวัด',
    'Departures in window',
    m.departures,
    'veh',
    'D=\\sum_v\\mathbf{1}_{0\\le d_v<T}',
    'n[0,' + T + ') = ' + last.departures,
    { eventRefs: records },
  )
  add(
    'rejected',
    'รถที่ถูกปฏิเสธ',
    'Rejected arrivals',
    m.rejected,
    'veh',
    'R=\\sum_v\\mathbf{1}_{K>0,\\;N(a_v^-)\\ge K}',
    'K = ' + d.lossK + ' · R = ' + m.rejected,
    {
      operands: { lossK: d.lossK, rejected: m.rejected },
      eventRefs: records,
      noteTh: 'เมื่อ K = 0 รถที่เกินพื้นที่ยังคงอยู่ในระบบ',
      noteEn: 'K = 0 retains vehicles extending past the storage boundary.',
    },
  )
  add(
    'residual',
    'คงค้างก่อนสิ้นช่วงวัด',
    'Residual system occupancy',
    m.residual,
    'veh',
    'N(T^-)=N(0^-)+A-D-R',
    m.initial + ' + ' + m.arrivals + ' − ' + m.departures + ' − ' + m.rejected,
    {
      dependencies: ['initial', 'arrivals', 'departures', 'rejected'],
      eventRefs: [ref(last)],
      operands: { initial: m.initial, A: m.arrivals, D: m.departures, R: m.rejected },
    },
  )
  add(
    'residualQ',
    'รถรอคงค้าง',
    'Residual waiting queue',
    m.residualQ,
    'veh',
    'Q(T^-)=N(T^-)-B(T^-)',
    last.n + ' − ' + last.busy,
    { dependencies: ['residual'], eventRefs: [ref(last)] },
  )
  const final = r.history[r.history.length - 1]
  add(
    'censored',
    'ยังอยู่เมื่อสิ้นสุดการติดตาม',
    'Unresolved at follow-up end',
    m.censored,
    'veh',
    'N(t_f)=Q(t_f)+B(t_f)',
    final.q + ' + ' + final.busy,
    { eventRefs: [ref(final)] },
  )
  add(
    'clearance',
    'เวลาระบายหลังสิ้นช่วง',
    'Clearance beyond window',
    m.clearance,
    's',
    't_{clear}=\\min\\{t\\ge T:N(t)=0\\}-T',
    m.censored ? 'N/A · N = ' + m.censored : final.time + ' − ' + T,
    { dependencies: ['censored', 'residual'], eventRefs: [ref(final)] },
  )

  const momentFormula = {
    constant: ['E[S]=s', '\\sigma_S=0', model],
    exponential: [
      'E[S]=1/\\mu_s',
      '\\sigma_S=E[S]',
      'NIST §1.3.6.6.7 https://www.itl.nist.gov/div898/handbook/eda/section3/eda3667.htm',
    ],
    uniform: [
      'E[S]=(a+b)/2',
      '\\sigma_S=(b-a)/\\sqrt{12}',
      'NIST §1.3.6.6.2 https://www.itl.nist.gov/div898/handbook/eda/section3/eda3662.htm',
    ],
    triangular: [
      'E[S]=(a+b+m)/3',
      '\\sigma_S=\\sqrt{((a-b)^2+(m-b)^2+(m-a)^2)/36}',
      'Triangle distribution, moments https://cran.wustl.edu/web/packages/triangle/vignettes/triangledistributionmath.html',
    ],
    gamma: [
      'k=(m/s)^2,\\quad\\theta=s^2/m,\\quad E[S]=k\\theta',
      '\\sigma_S=\\sqrt{k}\\theta',
      'NIST §1.3.6.6.11 https://www.itl.nist.gov/div898/handbook/eda/section3/eda366b.htm',
    ],
    lognormal: [
      '\\sigma_L^2=\\ln(1+s^2/m^2),\\quad\\mu_L=\\ln m-\\sigma_L^2/2',
      '\\sigma_S=m\\sqrt{e^{\\sigma_L^2}-1}',
      'NIST §1.3.6.6.9 https://www.itl.nist.gov/div898/handbook/eda/section3/eda3669.htm',
    ],
    empirical: ['m=\\sum_i w_i s_i/\\sum_i w_i', '\\sigma_S^2=\\sum_iw_i(s_i-m)^2/\\sum_iw_i', model],
    mixture: [
      'm=\\sum_iw_i m_i/\\sum_iw_i',
      '\\sigma_S^2=\\sum_iw_i(\\sigma_i^2+(m_i-m)^2)/\\sum_iw_i',
      model,
    ],
  }[d.service.kind]
  add(
    'serviceMean',
    'เวลาบริการเฉลี่ยที่กำหนด',
    'Nominal service mean',
    moments.mean,
    's',
    momentFormula[0],
    d.service.kind + ' · ' + JSON.stringify(moments.parameters),
    {
      operands: { mean: moments.mean, sd: moments.sd, ...moments.parameters },
      eventRefs: [],
      sourceRefs: [momentFormula[2]],
      noteTh: 'ค่าพื้นฐานก่อนใช้เงื่อนไขเฉพาะช่องหรือประเภทรถ',
      noteEn: 'Default distribution before lane and class overrides.',
    },
  )
  add(
    'serviceSd',
    'ส่วนเบี่ยงเบนมาตรฐานเวลาบริการ',
    'Service standard deviation',
    moments.sd,
    's',
    momentFormula[1],
    d.service.kind + ' · SD = ' + moments.sd,
    { dependencies: ['serviceMean'], eventRefs: [], sourceRefs: [momentFormula[2]] },
  )
  const channels: string[] = []
  nominal.forEach(({ terms, ...v }, i) => {
    const id = 'lane.' + (i + 1) + '.capacity'
    channels.push(id)
    add(
      id,
      'กำลังบริการช่อง ' + (i + 1),
      'Lane ' + (i + 1) + ' capacity',
      v.capacity,
      'veh/h',
      'C_j=3600\\sum_k w_k/\\sum_k w_k E[S_{jk}]',
      v.weight
        ? '3600 × (' +
            terms.map((t) => t.weight).join(' + ') +
            ') ÷ (' +
            terms.map((t) => t.weight + ' × ' + t.mean).join(' + ') +
            ')'
        : '0 eligible classes',
      {
        dependencies: terms.some((t) => t.source === 'default') ? ['serviceMean'] : [],
        eventRefs: [],
        operands: { lane: i + 1, ...v, eligibleClasses: JSON.stringify(terms) },
      },
    )
  })
  add(
    'capacity',
    'กำลังให้บริการตามสมมติฐาน',
    'Nominal capacity',
    m.capacity,
    'veh/h',
    'C=\\sum_j3600/E[S_j]',
    'c = ' + d.lanes + ' · C = ' + (m.capacity == null ? 'N/A' : nominal.map((l) => l.capacity).join(' + ')),
    {
      dependencies: channels,
      eventRefs: [],
      operands: { lanes: d.lanes, secondsPerHour: 3600 },
      noteTh: 'ใช้สัดส่วนประเภทรถที่มีสิทธิ์ในแต่ละช่องก่อนปิดช่อง ผลจริงขึ้นกับการเลือกช่องและการหยุดบริการ',
      noteEn:
        'Each lane uses the eligible class mix before closures. Routing and interruptions affect realized flow.',
    },
  )
  add(
    'demandRate',
    'อัตราที่มาถึงจริง',
    'Realized arrival rate',
    m.demandRate,
    'veh/h',
    '\\lambda=3600A/T',
    '3600 × ' + ratio(m.arrivals, T),
    { dependencies: ['arrivals'] },
  )
  add(
    'intensity',
    'อัตราส่วนปริมาณต่อกำลังบริการ',
    'Demand / capacity',
    m.intensity,
    'ratio',
    '\\lambda/C',
    ratio(m.demandRate, m.capacity),
    { dependencies: ['demandRate', 'capacity'] },
  )
  add(
    'throughput',
    'อัตรารถที่ออกจริง',
    'Throughput',
    m.throughput,
    'veh/h',
    '3600D/T',
    '3600 × ' + ratio(m.departures, T),
    { dependencies: ['duration', 'departures'] },
  )
  const work = m.lanes.reduce((s, l) => s + tick(l.working), 0)
  const open = m.lanes.reduce((s, l) => s + tick(l.open), 0)
  add(
    'utilization',
    'สัดส่วนเวลาทำงานของช่อง',
    'Working / available lane time',
    m.utilization,
    'fraction',
    'U=\\sum_j t_{work,j}/\\sum_j t_{open,j}',
    ratio(seconds(work), seconds(open)),
    {
      operands: { working: seconds(work), open: seconds(open) },
      noteTh: 'ไม่นับช่วงพักงาน นับเวลาที่ให้บริการคันเดิมจนจบเมื่อสั่งปิดช่องตามแผน',
      noteEn: 'Excludes paused time and includes completion of in-progress jobs during planned closures.',
    },
  )

  const example = sample[1] ?? sample[0]
  if (example)
    add(
      'waitExample',
      'ตัวอย่างเวลารอรายคัน',
      'Vehicle waiting example',
      example.wait,
      's',
      'w_v=b_v-a_v',
      'V' + example.id + ' · ' + example.start + ' − ' + example.arrival,
      {
        eventRefs: ['V' + example.id],
        operands: {
          arrival: example.arrival,
          start: example.start,
          lane: example.lane,
          service: example.service,
          departure: example.departure,
        },
      },
    )
  add(
    'sampleSize',
    'จำนวนรถที่ทราบเวลารอ',
    'Wait observations',
    m.sampleSize,
    'veh',
    'n=\\#\\{v:0\\le a_v<T,\\;b_v\\text{ known}\\}',
    sample.length + ' / ' + admitted.length,
    { dependencies: ['arrivals', 'rejected'], eventRefs: records },
  )
  add(
    'sumWait',
    'ผลรวมเวลารอที่ทราบ',
    'Observed total waiting',
    m.sumWait,
    'veh·s',
    '\\sum_v (b_v-a_v)',
    'Σ(b − a) = ' + m.sumWait,
    {
      dependencies: example ? ['waitExample', 'sampleSize'] : ['sampleSize'],
      eventRefs: records,
      operands: { sumWait: m.sumWait, observed: sample.length, admitted: admitted.length },
    },
  )
  add(
    'meanWait',
    'เวลารอเฉลี่ย',
    'Mean waiting time',
    m.meanWait,
    's',
    '\\overline{W_q}=\\frac{\\sum_v(b_v-a_v)}{n}',
    m.meanWait == null ? 'N/A · n = ' + sample.length : ratio(m.sumWait, m.sampleSize),
    {
      dependencies: ['sumWait', 'sampleSize'],
      operands: { sumWait: m.sumWait, n: m.sampleSize },
      eventRefs: records,
      noteTh: 'รวมรถที่ไม่ต้องรอ ติดตามรถที่รับเข้าระบบจนเริ่มบริการ หากไม่มีรถหรือยังมีรถที่ไม่ทราบเวลารอจะไม่ให้ค่าเฉลี่ย',
      noteEn: 'Includes zero waits and post-window starts. No mean for empty or incomplete wait samples.',
    },
  )
  add(
    'maxWait',
    'เวลารอสูงสุด',
    'Maximum wait',
    m.maxWait,
    's',
    '\\max_v (b_v-a_v)',
    'max = ' + (m.maxWait ?? 'N/A'),
    { dependencies: ['sampleSize'], eventRefs: records },
  )
  add(
    'probabilityWait',
    'สัดส่วนรถที่ต้องรอ',
    'Observed waiting share',
    m.probabilityWait,
    'fraction',
    '\\#\\{v:b_v>a_v\\}/n',
    m.probabilityWait == null ? 'N/A' : ratio(sample.filter((v) => v.wait! > 0).length, sample.length),
    { dependencies: ['sampleSize'], eventRefs: records },
  )
  add(
    'meanTotal',
    'เวลาเฉลี่ยในระบบ',
    'Mean system time',
    m.meanTotal,
    's',
    '\\sum_v(d_v-a_v)/n',
    m.meanTotal == null
      ? 'N/A'
      : ratio(seconds(admitted.reduce((s, v) => s + tick(v.total!), 0)), admitted.length),
    { dependencies: ['sampleSize', 'censored'], eventRefs: records },
  )
  add(
    'emptyFraction',
    'สัดส่วนเวลาที่ระบบว่าง',
    'Time empty',
    m.emptyFraction,
    'fraction',
    '\\sum_{i:N_i=0}\\Delta t_i/T',
    ratio(
      sum((x) => Number(!x.n)),
      T,
    ),
    { dependencies: ['duration'] },
  )

  add(
    'peakTime',
    'เวลาแรกที่ระยะครอบครองสูงสุด',
    'First peak time',
    m.peakTime,
    's',
    '\\min\\{t_i:X_i=\\max_j X_j\\}',
    'min(' + m.peakTimes.slice(0, 4).join(', ') + (m.peakTimes.length > 4 ? ', …' : '') + ')',
    {
      eventRefs: peakRefs,
      operands: { first: m.peakTime, peakEpisodes: m.peakTimes.length },
    },
  )
  add(
    'peakState',
    'จำนวนรถ ณ เวลาที่ระยะสูงสุดครั้งแรก',
    'Occupancy at first distance peak',
    peak.n,
    'veh',
    'N=N_0+A-D-R=Q+B',
    't = ' +
      peak.time +
      ' s · ' +
      m.initial +
      ' + ' +
      peak.arrivals +
      ' − ' +
      peak.departures +
      ' − ' +
      peak.rejected +
      ' = ' +
      peak.q +
      ' + ' +
      peak.busy,
    {
      eventRefs: peakRefs,
      dependencies: ['peakTime', 'initial'],
      operands: {
        arrivals: peak.arrivals,
        departures: peak.departures,
        rejected: peak.rejected,
        waiting: peak.q,
        serving: peak.busy,
      },
    },
  )
  const snapshot = snapshotStep(d, r, peak)
  add(
    'peakM',
    'ระยะครอบครองสูงสุด',
    'Peak occupied distance',
    m.peakM,
    'm',
    d.geometry === 'pitch'
      ? 'X_{max}=\\max_{i,j}(n_{ij}p+o_{ij})'
      : 'X_{max}=\\max_{i,j}\\left(\\sum_{v=1}^n l_v+\\sum_{v=2}^n g_v+o_{ij}\\right)',
    snapshot.substitution,
    {
      dependencies: ['peakState'],
      eventRefs: snapshot.eventRefs,
      operands: snapshot.operands,
      noteTh: 'รวมคันรับบริการ คิดแยกตามช่องหรือแถวร่วม ช่องขนานไม่บวกต่อกัน',
      noteEn:
        'Includes service occupancy and uses the longest individual path, with no sum across parallel lanes.',
    },
  )
  const maxima = [
    ['peakQ', 'รถรอสูงสุด', 'Peak waiting', 'q', 'Q', 'veh'],
    ['peakN', 'รถในระบบสูงสุด', 'Peak system occupancy', 'n', 'N', 'veh'],
    ['peakWaitingLength', 'ระยะรถรอสูงสุด', 'Peak waiting length', 'waitingLength', 'X_q', 'm'],
    ['peakOverflow', 'จำนวนรถเกินแนวสูงสุด', 'Peak vehicles beyond boundary', 'overflow', 'O', 'veh'],
    ['peakUpstream', 'รถรอเกินพื้นที่สูงสุด', 'Peak upstream waiters', 'upstream', 'O_q', 'veh'],
  ] as const
  for (const [id, th, en, key, symbol, unit] of maxima) {
    const x = rows.find((x) => x[key] === m[id])!
    add(id, th, en, m[id], unit, '\\max_i ' + symbol + '(t_i)', symbol + '(' + x.time + ') = ' + x[key], {
      eventRefs: [ref(x)],
      operands: { time: x.time, [key]: x[key] },
    })
  }
  for (const [id, th, en, key, symbol, unit] of [
    ['meanQ', 'จำนวนรถรอเฉลี่ยตามเวลา', 'Time-average queue', 'q', 'Q', 'veh'],
    ['meanN', 'จำนวนรถในระบบเฉลี่ยตามเวลา', 'Time-average occupancy', 'n', 'N', 'veh'],
    ['meanM', 'ระยะครอบครองเฉลี่ยตามเวลา', 'Time-average length', 'x', 'X', 'm'],
  ] as const) {
    const total = sum((x) => x[key])
    add(id, th, en, m[id], unit, '\\sum_i ' + symbol + '_i\\Delta t_i/T', ratio(total, T), {
      dependencies: ['duration'],
      operands: { weightedSum: total, T },
    })
  }

  const storage = metres(um(d.storage))
  const reserve = metres(um(d.reserve))
  const overrides = m.lanes.some((l) => l.storage !== m.storage)
  add(
    'storage',
    overrides ? 'ระยะตั้งต้นหลังหักระยะเว้น ดูค่ารายช่อง' : 'พื้นที่ใช้ได้จริง',
    overrides ? 'Default usable storage, see lane overrides' : 'Usable storage',
    m.storage,
    'm',
    'S=S_0-r',
    storage + ' − ' + reserve,
    {
      operands: { storage, reserve, inputStorage: d.storage, inputReserve: d.reserve },
      sourceRefs: [
        model,
        'TxDOT §4.5.5 · Queue length and storage context only · https://www.txdot.gov/content/txdotoms/us/en/manuals/des/tsp/chapter-4-traffic-analysis-methodology--tools--and/4-5-moes/4-5-5-queue-length.html',
      ],
      eventRefs: [],
    },
  )
  const worst = rows.find((row) => row.excess === m.peakExcess)!
  const line = worst.lanes.find((l) => l.excess === worst.excess)!
  add(
    'peakExcessTime',
    'เวลาแรกที่เกินพื้นที่มากที่สุด',
    'First worst overrun',
    m.peakExcessTime,
    's',
    '\\min\\{t_i:E_i=E_{max},E_i>0\\}',
    't = ' + (m.peakExcessTime ?? 'N/A'),
    { dependencies: ['peakExcess'], eventRefs: m.peakExcessTime == null ? history : [ref(worst)] },
  )
  add(
    'peakExcess',
    'ระยะเกินสูงสุด',
    'Peak overrun',
    m.peakExcess,
    'm',
    '\\max_{i,j}(0,X_{ij}-S_j)',
    'max(0, ' + line.x + ' − ' + line.storage + ')',
    {
      dependencies: ['storage', 'peakM'],
      eventRefs: [ref(worst)],
      operands: { t: worst.time, lane: line.lane, X: line.x, S: line.storage },
    },
  )
  const exceedRefs = ['Intervals[1,' + m.episodes + ']']
  const first = r.intervals[0]
  const uniform = first && r.intervals.every((x) => x.duration === first.duration)
  add(
    'episodes',
    'จำนวนช่วงที่เกินพื้นที่',
    'Exceedance episodes',
    m.episodes,
    'episodes',
    '\\#\\operatorname{components}\\left(\\bigcup_{i,j:X_{ij}>S_j}[t_i,t_{i+1})\\right)',
    'n = ' + m.episodes + (first ? ' · [' + first.start + ', ' + first.end + ') s' : ''),
    {
      dependencies: ['storage'],
      eventRefs: [...history, ...exceedRefs],
      noteTh: 'รวมช่วงต่อเนื่องและช่วงทับซ้อนข้ามช่องเป็นครั้งเดียว ระยะเท่าพื้นที่พอดีไม่นับว่าเกิน',
      noteEn: 'Merge touching and overlapping intervals across lanes. Equality is full, without exceedance.',
    },
  )
  add(
    'exceed',
    'เวลารวมที่เกินพื้นที่',
    'Total exceedance time',
    m.exceed,
    's',
    't_{over}=\\sum_i\\Delta t_i\\mathbf{1}_{\\exists j:X_{ij}>S_j}',
    uniform
      ? '(' + first.end + ' − ' + first.start + ') × ' + m.episodes
      : 'ΣΔt = ' + r.intervals.reduce((v, i) => v + tick(i.duration), 0) + ' ms ÷ 1000',
    {
      dependencies: ['episodes'],
      eventRefs: exceedRefs,
      operands: { episodes: m.episodes, totalSeconds: m.exceed },
    },
  )
  add(
    'exceedMinutes',
    'เวลารวมที่เกินพื้นที่เป็นนาที',
    'Exceedance minutes',
    m.exceed / 60,
    'min',
    't_{over}/60',
    ratio(m.exceed, 60),
    { dependencies: ['exceed'], eventRefs: exceedRefs },
  )
  add(
    'fraction',
    'สัดส่วนเวลาเกินพื้นที่',
    'Fraction of time in exceedance',
    m.fraction,
    'fraction',
    't_{over}/T',
    ratio(m.exceed, T),
    { dependencies: ['duration', 'exceed'], eventRefs: exceedRefs },
  )
  add(
    'excessVehicleSeconds',
    'ผลรวมคัน·วินาทีส่วนเกิน',
    'Vehicle-seconds beyond storage',
    m.excessVehicleSeconds,
    'veh·s',
    '\\sum_i O_i\\Delta t_i',
    'Σ O × Δt = ' + sum((x) => x.overflow),
    {
      dependencies: ['peakOverflow'],
      noteTh: 'ถ่วงด้วยจำนวนคันที่ท้ายรถพ้นแนว จึงต่างจากเวลารวมที่เกินพื้นที่',
      noteEn:
        'Weighted by the number of vehicle rears beyond the line. Distinct from elapsed exceedance time.',
    },
  )
  add(
    'upstreamVehicleSeconds',
    'ผลรวมคัน·วินาทีที่รอนอกพื้นที่',
    'Upstream waiting vehicle-seconds',
    m.upstreamVehicleSeconds,
    'veh·s',
    '\\sum_i O_{q,i}\\Delta t_i',
    'Σ Oq × Δt = ' + sum((x) => x.upstream),
    {
      dependencies: ['peakUpstream'],
      noteTh: 'นับเฉพาะรถรอ ไม่รวมรถที่อยู่ในตำแหน่งบริการ',
      noteEn: 'Only waiting vehicles are counted. Service positions are excluded.',
    },
  )
  function spillDetails(s: Spill, prefix: string, label: string, detail = false) {
    const opts = { scope: scope + ' · ' + label }
    if (detail) {
      add(
        prefix + 'peakM',
        'ระยะสูงสุด',
        'Peak length',
        s.peakM,
        'm',
        '\\max_i X_i',
        'max X = ' + s.peakM,
        opts,
      )
      add(
        prefix + 'peakExcess',
        'ระยะเกินสูงสุด',
        'Peak overrun',
        s.peakExcess,
        'm',
        '\\max(0,\\max_i X_i-S)',
        'max(0, ' + s.peakM + ' − ' + s.storage + ')',
        opts,
      )
      add(
        prefix + 'exceed',
        'เวลาเกินพื้นที่',
        'Time beyond line',
        s.exceed,
        's',
        '\\sum_{i:X_i>S}\\Delta t_i',
        'S = ' + s.storage + ' · ΣΔt = ' + s.exceed,
        opts,
      )
      add(
        prefix + 'episodes',
        'จำนวนครั้งที่เกินพื้นที่',
        'Spill episodes',
        s.episodes,
        'episodes',
        '\\#\\{\\text{merged intervals}\\}',
        'n = ' + s.intervals.length,
        opts,
      )
      add(
        prefix + 'fraction',
        'สัดส่วนเวลาที่เกินพื้นที่',
        'Time fraction',
        s.fraction,
        'fraction',
        't_{over}/T',
        ratio(s.exceed, T),
        opts,
      )
    }
    add(
      prefix + 'maxRatio',
      'อัตราส่วนระยะต่อพื้นที่สูงสุด',
      'Maximum length / storage',
      s.maxRatio,
      'ratio',
      '\\max_{i,j}X_{ij}/S_j',
      detail ? ratio(s.peakM, s.storage) : 'max(X / S) = ' + (s.maxRatio ?? 'N/A'),
      opts,
    )
    add(
      prefix + 'first',
      'เวลาเริ่มเกินพื้นที่ครั้งแรก',
      'First exceedance',
      s.first,
      's',
      '\\min\\{t_i:X_i>S\\}',
      'min = ' + (s.first ?? 'N/A'),
      opts,
    )
    add(
      prefix + 'longest',
      'ระยะเวลาต่อครั้งที่นานที่สุด',
      'Longest episode',
      s.longest,
      's',
      '\\max_k(e_k-b_k)',
      'max = ' + s.longest,
      opts,
    )
    add(
      prefix + 'meanDuration',
      'ระยะเวลาเฉลี่ยต่อครั้ง',
      'Mean episode duration',
      s.meanDuration,
      's',
      '\\sum_k(e_k-b_k)/n',
      s.episodes ? ratio(s.exceed, s.episodes) : '0 episodes',
      opts,
    )
  }
  spillDetails(m.spill, 'spill.', 'Site')
  m.boundaries.forEach((b, i) => spillDetails(b, 'boundary.' + i + '.', 'Boundary ' + (i + 1), true))
  m.periods.forEach((p, i) => {
    const span = '[' + p.start + ', ' + p.end + ') s'
    const opts = { scope: scope + ' · ' + span, operands: { ...p }, eventRefs: ['Queue History · ' + span] }
    add(
      'period.' + i + '.exceed',
      'เวลาล้น ' + span,
      'Time over storage ' + span,
      p.exceed,
      's',
      '\\sum_{i:E_i>0}|[t_i,t_{i+1})\\cap[a,b)|',
      span + ' · ' + tick(p.exceed) + ' ms ÷ 1000',
      opts,
    )
    add(
      'period.' + i + '.residual',
      'รถคงเหลือ ' + span,
      'Residual ' + span,
      p.residual,
      'veh',
      'N(b^-)=N(a^-)+A-D-R',
      p.initial + ' + ' + p.arrivals + ' − ' + p.departures + ' − ' + p.rejected,
      opts,
    )
  })
  for (const l of m.lanes) {
    const prefix = 'lane.' + l.lane + '.'
    const opts = { scope: scope + ' · ' + l.name }
    spillDetails(l, prefix, l.name, true)
    if (l.lane)
      add(
        prefix + 'utilization',
        'สัดส่วนเวลาทำงาน',
        'Lane utilization',
        l.utilization,
        'fraction',
        'U_j=t_{work,j}/t_{open,j}',
        ratio(l.working, l.open),
        { ...opts, operands: { work: l.working, open: l.open } },
      )
    add(
      prefix + 'meanQ',
      'จำนวนรถรอเฉลี่ย',
      'Time-average waiting',
      l.meanQ,
      'veh',
      '\\sum_i Q_{ij}\\Delta t_i/T',
      ratio(
        sum((x) => x.lanes.find((k) => k.lane === l.lane)?.q ?? 0),
        T,
      ),
      opts,
    )
    add(
      prefix + 'peakQ',
      'รถรอสูงสุด',
      'Peak waiting',
      l.peakQ,
      'veh',
      '\\max_i Q_{ij}',
      'max Q = ' + l.peakQ,
      opts,
    )
  }

  function quantiles(
    prefix: string,
    th: string,
    en: string,
    set: Percentiles | null,
    unit: string,
    data: (readonly [number, number])[],
    base: string[],
    time = false,
  ) {
    const total = data.reduce((s, [, w]) => s + w, 0)
    for (const key of ['p50', 'p85', 'p95', 'p99'] as const) {
      const value = set?.[key] ?? null
      const pct = Number(key.slice(1))
      const rank = Math.ceil((total * pct) / 100)
      const reached = data.reduce((s, [v, w]) => s + (value != null && v <= value ? w : 0), 0)
      const suffix = ' ' + key.toUpperCase()
      add(
        prefix + '.' + key,
        th + suffix,
        en + suffix,
        value,
        unit,
        rankFormula,
        value == null
          ? 'N/A'
          : 'p = ' + pct + '% · ' + reached + ' ≥ ' + rank + ' / ' + total + (time ? ' ms' : ''),
        {
          operands: { p: pct / 100, n: data.length, weight: time ? 'ms' : '1', total, rank, reached },
          eventRefs: base,
          scope: base === runs ? 'DES · ' + stats.runs + ' runs' : scope,
          noteTh:
            'ค่าน้อยที่สุดที่สัดส่วนสะสมถึงระดับเป้าหมาย ' + (time ? 'ถ่วงตามเวลารวมช่วงศูนย์' : 'แต่ละตัวอย่างมีน้ำหนักเท่ากัน'),
          noteEn:
            'Smallest value meeting the CDF target. ' +
            (time ? 'Duration weights include empty intervals.' : 'Equal observation weights.'),
        },
      )
    }
  }
  quantiles(
    'timeQ',
    'จำนวนรถรอตามเวลา',
    'Time-weighted waiting',
    m.timeQ,
    'veh',
    rows.map((x) => [x.q, dt(x)]),
    history,
    true,
  )
  quantiles(
    'timeN',
    'จำนวนรถในระบบตามเวลา',
    'Time-weighted occupancy',
    m.timeN,
    'veh',
    rows.map((x) => [x.n, dt(x)]),
    history,
    true,
  )
  quantiles(
    'timeX',
    'ระยะครอบครองตามเวลา',
    'Time-weighted length',
    m.timeX,
    'm',
    rows.map((x) => [x.x, dt(x)]),
    history,
    true,
  )
  quantiles(
    'arrivalQ',
    'จำนวนรถรอก่อนรถเข้าทีละคัน',
    'Waiting before each arrival',
    m.arrivalQ,
    'veh',
    vehicles.map((v) => [v.beforeQ, 1]),
    records,
  )
  quantiles(
    'arrivalX',
    'ระยะก่อนรถเข้าทีละคัน',
    'Length before each arrival',
    m.arrivalX,
    'm',
    vehicles.map((v) => [v.beforeX, 1]),
    records,
  )
  quantiles(
    'wait',
    'เวลารอรายคัน',
    'Individual waits',
    m.wait,
    's',
    sample.map((v) => [v.wait!, 1]),
    records,
  )
  quantiles(
    'peak',
    'ระยะสูงสุดรายรอบ',
    'Replication peaks',
    stats.peak,
    'm',
    r.summaries.map((s) => [s.peakM, 1]),
    runs,
  )
  add(
    'p95',
    'ระยะตามเวลา P95',
    'Time-weighted P95 length',
    m.p95,
    'm',
    'F_X^{-1}(0.95)',
    'P95 = ' + m.timeX.p95,
    { dependencies: ['timeX.p95'] },
  )

  const multi = { scope: 'DES · ' + d.phase + ' · ' + stats.runs + ' runs', eventRefs: runs }
  add(
    'maxPeak',
    'ระยะสูงสุดทุกรอบ',
    'Maximum across replications',
    stats.maxPeak,
    'm',
    '\\max_r X_{max,r}',
    'max = ' + stats.maxPeak,
    multi,
  )
  const maxTime = r.summaries.reduce((best, a) => (a.exceed > best.exceed ? a : best))
  add(
    'maxExceed',
    'เวลาล้นรวมมากที่สุดต่อรอบ',
    'Longest total exceedance in a run',
    maxTime.exceed,
    's',
    '\\max_r t_{over,r}',
    'R' + maxTime.replication + ' · ' + maxTime.exceed + ' s',
    { ...multi, operands: { replication: maxTime.replication, exceed: maxTime.exceed } },
  )
  add(
    'meanExceed',
    'เวลาเกินพื้นที่เฉลี่ยทุกรอบ',
    'Mean exceedance across runs',
    stats.meanExceed,
    's',
    '\\sum_r t_{over,r}/R',
    ratio(
      r.summaries.reduce((s, x) => s + x.exceed, 0),
      stats.runs,
    ),
    multi,
  )
  add(
    'meanFraction',
    'สัดส่วนเวลาเกินเฉลี่ยทุกรอบ',
    'Mean exceedance time share',
    stats.meanFraction,
    'fraction',
    '\\sum_r (t_{over,r}/T)/R',
    ratio(
      r.summaries.reduce((s, x) => s + x.fraction, 0),
      stats.runs,
    ),
    multi,
  )
  add(
    'stats.meanWait',
    'เวลารอเฉลี่ยของรอบ',
    'Mean of replication waits',
    stats.meanWait,
    's',
    '\\sum_r \\overline{W}_{q,r}/R',
    stats.meanWait == null
      ? 'N/A'
      : ratio(
          r.summaries.reduce((s, x) => s + x.meanWait!, 0),
          stats.runs,
        ),
    multi,
  )
  add(
    'risk',
    'สัดส่วนรอบที่เกินพื้นที่',
    'Share of runs with exceedance',
    stats.risk,
    'fraction',
    '\\hat p=\\sum_r\\mathbf{1}_{t_{over,r}>0}/R',
    stats.random ? ratio(stats.hits, stats.runs) : 'N/A · deterministic',
    {
      ...multi,
      operands: { hits: stats.hits, runs: stats.runs, seed: d.seed, rng: RNG_NAME, phase: d.phase },
      noteTh: 'นับแต่ละรอบที่เกินอย่างน้อยหนึ่งครั้ง การจำลองแบบกำหนดแน่นอนรายงานเพียงพบหรือไม่พบ',
      noteEn: 'At least one episode per run. Deterministic runs indicate occurrence only.',
    },
  )
  if (stats.wilson) {
    const formula = '\\frac{\\hat p+z^2/(2R)\\pm z\\sqrt{\\hat p(1-\\hat p)/R+z^2/(4R^2)}}{1+z^2/R}'
    for (const i of [0, 1] as const) {
      add(
        'wilson.' + i,
        'Wilson 95% ' + (i ? 'ขอบบน' : 'ขอบล่าง'),
        'Wilson 95% ' + (i ? 'upper' : 'lower'),
        stats.wilson[i],
        'fraction',
        formula,
        'p = ' + stats.risk + ' · R = ' + stats.runs + ' · z = ' + z95,
        {
          ...multi,
          dependencies: ['risk'],
          sourceRefs: [wilsonRef],
          operands: { p: stats.risk, R: stats.runs, z: z95 },
        },
      )
    }
    add(
      'precision',
      'ครึ่งความกว้างช่วง Wilson',
      'Wilson half-width',
      stats.precision,
      'fraction',
      '(U-L)/2',
      '(' + stats.wilson[1] + ' − ' + stats.wilson[0] + ') ÷ 2',
      { ...multi, dependencies: ['wilson.0', 'wilson.1'], operands: { target: d.precision } },
    )
    if (stats.suggestedRuns != null) {
      const adjusted = (stats.hits + z95 ** 2 / 2) / (stats.runs + z95 ** 2)
      add(
        'suggestedRuns',
        'จำนวนรอบยืนยันโดยประมาณ',
        'Estimated confirmation runs',
        stats.suggestedRuns,
        'runs',
        '\\max(R_{min},\\lceil z^2p^*(1-p^*)/e^2\\rceil)',
        'p* = (' +
          stats.hits +
          ' + z²/2) ÷ (' +
          stats.runs +
          ' + z²) = ' +
          adjusted +
          ' · e = ' +
          d.precision +
          ' · min = ' +
          d.minRuns,
        {
          ...multi,
          dependencies: ['precision'],
          operands: {
            min: d.minRuns,
            cap: d.maxRuns,
            e: d.precision,
            H: stats.hits,
            R: stats.runs,
            z: z95,
            adjusted,
          },
          noteTh: 'ใช้ประมาณการเพื่อกำหนดจำนวนรอบยืนยันอิสระล่วงหน้า ยังไม่รับประกันความแม่นยำ',
          noteEn: 'Plan a separate fixed confirmation sample. Precision is not guaranteed.',
        },
      )
    }
    for (const [id, th, en, ci, unit, dependency] of [
      ['p95CI', 'ระยะสูงสุด P95', 'P95 peak', stats.p95CI, 'm', 'peak.p95'],
      ['waitCI', 'เวลารอเฉลี่ย', 'Mean wait', stats.waitCI, 's', 'stats.meanWait'],
    ] as const)
      if (ci) {
        for (const i of [0, 1] as const)
          add(
            id + '.' + i,
            th + ' · Bootstrap 95% ' + (i ? 'ขอบบน' : 'ขอบล่าง'),
            en + ' · Bootstrap 95% ' + (i ? 'upper' : 'lower'),
            ci[i],
            unit,
            'F_{\\theta^*}^{-1}(' + (i ? 0.975 : 0.025) + ')',
            'B = ' + bootstrapSize + ' · R = ' + stats.runs,
            {
              ...multi,
              dependencies: [dependency],
              sourceRefs: [model, bootstrapRef],
              operands: {
                B: bootstrapSize,
                runs: stats.runs,
                seed: seedFor(d, 0),
                stream: streams.bootstrap,
                rank: Math.ceil((i ? 0.975 : 0.025) * bootstrapSize),
              },
              noteTh: 'สุ่มคืนทั้งรอบ กรณีตัวอย่างน้อยหรือข้อมูลไม่ต่อเนื่อง ช่วงประมาณค่าปลายการแจกแจงอาจแคบเกินไป',
              noteEn:
                'Resample entire runs with replacement. Sparse and discrete tails can produce overly narrow intervals.',
            },
          )
      }
  }
  return trace
}
