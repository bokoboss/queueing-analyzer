import { deterministic, erlang, finite, unlimited } from './distributions'
import { quickSchema, type QuickInput, type QuickResult } from './schema'
import { traceResult } from './trace'

const sources = {
  Q1: 'W. Whitt, IEOR 6707 (2002), Homework 1e, Eqs. 1.1–1.2, 1.7, 2.1–2.5, 2.7. https://www.columbia.edu/~ww2040/ErlangBandCFormulas.pdf',
  Q2: 'MIT 6.262 (2011), Lecture 13, slides 10–15. https://ocw.mit.edu/courses/6-262-discrete-stochastic-processes-spring-2011/444d1c582426b279a044253f2d116d41_MIT6_262S11_lec13.pdf',
  Q3: 'MIT, Urban Operations Research §4.5 Eq. 4.24. https://www.mit.edu/course/other/urban_or_book/www/book/chapter4/4.5.html',
  Q4: 'MIT, Urban Operations Research §4.6.4. https://www.mit.edu/course/other/urban_or_book/www/book/chapter4/4.6.4.html',
  Q5: 'Columbia, Notes on CTMC §1.15, PASTA. https://www.columbia.edu/~ks20/4106-18-Fall/Notes-CTMC.pdf#page=23',
  Q6: 'MIT 6.262 (2011), Lecture 5, Splitting a Poisson process. https://ocw.mit.edu/courses/6-262-discrete-stochastic-processes-spring-2011/9f76a2356ac8abdd15a8d06c151f723b_MIT6_262S11_lec05.pdf#page=5',
  Q7: 'The M/G/1 System, Ch. 9, Eqs. 1–4. https://www.cs.emory.edu/~cheung/Courses/MyInterests/QueueingTheory/IvoAdan/h9.pdf#page=3',
}

function assumptions(x: QuickInput, loss: boolean, stable: boolean) {
  const md = x.model === 'M/D/1'
  const mg = x.model === 'M/G/1'
  const refs: (keyof typeof sources)[] = ['Q2', 'Q5']
  if (loss) refs.push('Q3', 'Q4')
  else if (md || (mg && x.sd === 0)) refs.push('Q7')
  else if (!mg) refs.push('Q1', 'Q3')
  if (x.independent) refs.push('Q6')
  const timeTh = md ? 'คงที่' : mg ? 'อิสระจากกัน แจกแจงเหมือนกันและมีโมเมนต์อันดับสองจำกัด' : 'แบบเอ็กซ์โพเนนเชียล'
  const timeEn = md ? 'constant' : mg ? 'i.i.d. with a finite second moment' : 'i.i.d. exponential'
  const th = [
    'การมาถึงเป็นกระบวนการปัวซงอัตราคงที่ ให้บริการตามลำดับที่มาถึง เวลาบริการ' + timeTh + 'และเป็นอิสระจากการมาถึง',
    x.independent
      ? 'สุ่มเข้าแต่ละแถวด้วยโอกาสเท่ากัน ผลทุกค่าเป็นของหนึ่งแถว'
      : x.c > 1
        ? 'แถวร่วม ทุกช่องมีอัตราบริการเท่ากัน'
        : 'หนึ่งช่องบริการ',
    loss ? 'ระบบรับได้รวม ' + x.K + ' หน่วย เมื่อเต็มจะปฏิเสธผู้มาใหม่โดยไม่มีการกลับมาเข้าซ้ำ' : 'ไม่จำกัดขนาดแถว',
    stable
      ? 'ประเมินสภาวะคงตัว วิธีนี้ไม่แสดงจังหวะรถมาเป็นกลุ่มหรือระยะล้นจริง'
      : 'เมื่ออัตรามาถึงไม่น้อยกว่ากำลังบริการ ไม่มีค่าเฉลี่ยที่สภาวะคงตัว ให้จำลองตามช่วงเวลา',
  ]
  const en = [
    'Stationary Poisson arrivals, FCFS, ' + timeEn + ' service independent of arrivals.',
    x.independent
      ? 'Uniform random split. All outputs refer to one lane.'
      : x.c > 1
        ? 'Shared queue with identical servers.'
        : 'One server.',
    loss
      ? 'Capacity ' + x.K + ' includes service. Blocked arrivals leave without retrying.'
      : 'Unlimited queue.',
    stable
      ? 'Steady state excludes platoon timing and physical spillback.'
      : 'Demand reaches or exceeds capacity. No finite steady-state means. Use a finite-horizon simulation.',
  ]
  return {
    assumptionTh: th.join(' '),
    assumptionEn: en.join(' '),
    references: refs.map((ref) => '[' + ref + '] ' + sources[ref]),
  }
}

export interface Calculation {
  result: QuickResult
  secondMoment?: number
  slack: number
  loss?: ReturnType<typeof finite>
  md?: ReturnType<typeof deterministic>
  erlang?: ReturnType<typeof erlang>
  unlimited?: ReturnType<typeof unlimited>
}

// summaryOnly avoids trace and distribution work for the sensitivity grid.
// All means still use the same equations as the full analysis.
function compute(x: QuickInput, summaryOnly = false): Calculation {
  const loss = x.model.endsWith('/K')
  const c = x.independent ? 1 : x.c
  const lambda = x.independent ? x.lambda / x.c : x.lambda
  // Preserve direct rate input at the stability boundary. For example
  // 3600 / (3600 / 367) would make an exactly critical system seem stable.
  const mu = x.enteredRate ?? 3600 / x.service
  const capacity = c * mu
  const rho = lambda / capacity
  const slack = (capacity - lambda) / capacity
  const stable = loss || lambda < capacity
  const scope = x.independent ? 'per lane (1–' + x.c + ')' : 'system'
  const result: QuickResult = {
    trace: [],
    model: x.model,
    unit: x.unit,
    lambda,
    mu,
    c,
    capacity,
    rho,
    stable,
    scope,
    utilization: null,
    throughput: null,
    Wq: null,
    W: null,
    Lq: null,
    L: null,
    P0: null,
    Pwait: null,
    Pblock: null,
    pn: [],
    tail: null,
    pq: [],
    qTail: null,
    quantiles: [],
    warnings: [],
    ...assumptions(x, loss, stable),
  }
  const calculation: Calculation = { result, slack }
  if (!stable) {
    result.warnings.push('NO_STEADY_STATE')
    return calculation
  }
  if (loss) {
    const f = (calculation.loss = finite(lambda, mu, c, x.K))
    result.Pblock = f.Pblock
    result.Pwait = f.Pwait
    result.utilization = f.utilization
    result.throughput = f.throughput
    result.L = f.L
    result.Lq = f.Lq
    result.Wq = f.throughput > 0 ? (3600 * f.Lq) / f.throughput : 0
    result.W = f.throughput > 0 ? (3600 * f.L) / f.throughput : x.service
    result.pn = f.pn
    result.pq = f.pq
    result.qTail = f.qTail
    result.P0 = f.pn[0]
    result.tail = f.tail
    result.quantiles = f.quantiles
    if (Math.abs(mu * f.busy - f.throughput) > 1e-9 * Math.max(1, f.throughput))
      throw new Error('FINITE_FLOW_IMBALANCE')
    return calculation
  }
  result.throughput = lambda
  result.utilization = rho
  if (x.model === 'M/D/1' || x.model === 'M/G/1') {
    const sd = x.model === 'M/D/1' ? 0 : x.sd
    const m2 = (calculation.secondMoment = (x.service ** 2 + sd ** 2) / 3600 ** 2)
    result.Wq = (3600 * lambda * m2) / (2 * slack)
    result.P0 = slack
    result.Pwait = rho
    if (!summaryOnly && (sd === 0 || lambda === 0)) {
      const d = (calculation.md = deterministic(rho, slack))
      result.pn = d.pn
      result.pq = d.pq
      result.qTail = d.qTail
      result.tail = d.tail
      result.quantiles = d.quantiles
    }
  } else {
    const e = (calculation.erlang = erlang(lambda, mu, c))
    result.Pwait = e.C
    result.Wq = (3600 * e.C) / (capacity - lambda)
    if (!summaryOnly) {
      const d = (calculation.unlimited = unlimited(lambda, mu, c, e.C))
      result.P0 = d.pn[0]
      result.pn = d.pn
      result.pq = d.pq
      result.qTail = d.qTail
      result.tail = d.tail
      result.quantiles = d.quantiles
    }
  }
  result.W = result.Wq + x.service
  result.Lq = (lambda * result.Wq) / 3600
  result.L = (lambda * result.W) / 3600
  if (!summaryOnly && result.pn.length && result.quantiles.length !== 4)
    result.warnings.push('QUANTILE_RANGE_EXCEEDED')
  return calculation
}

export function analyze(input: QuickInput, runId: string): QuickResult {
  const x = quickSchema.parse(input)
  const calculation = compute(x)
  const { erlang, md, loss, unlimited, result } = calculation
  if (result.stable && result.lambda > 0) {
    if (!loss && calculation.slack < 0.0005) result.warnings.push('NEAR_CAPACITY')
    if (result.P0 === 0 || result.Pblock === 0 || (result.Pwait === 0 && (!loss || x.K > result.c)))
      result.warnings.push('PROBABILITY_UNDERFLOW')
    result.recurrence = []
    if (erlang) result.recurrence.push({ series: 'B_i', values: erlang.steps })
    if (md) result.recurrence.push({ series: 'a_i', values: md.a }, { series: 'u_i', values: md.u })
    const weights = loss ?? unlimited
    if (weights) result.recurrence.push({ series: 'log(w_n)', values: weights.logWeights })
  }
  calculation.result.trace = traceResult(runId, x, calculation)
  return calculation.result
}

export interface SensitivityPoint {
  input: QuickInput
  state: 'ok' | 'unstable' | 'invalid'
  values: Pick<QuickResult, 'Wq' | 'Lq' | 'W' | 'L'>
}

export function sensitivity(input: QuickInput): SensitivityPoint[][] {
  const x = quickSchema.parse(input)
  const multi = x.model.startsWith('M/M/')
  const model = multi ? (x.model.endsWith('/K') ? 'M/M/c/K' : 'M/M/c') : x.model
  const base = x.lambda || (x.c * 3600) / x.service
  const rates = [
    ...new Set([...(x.lambda ? [] : [0]), ...[0.1, 0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.2].map((f) => base * f)]),
  ]
  const channels = multi
    ? [
        ...new Set([
          1,
          2,
          3,
          4,
          5,
          6,
          7,
          8,
          9,
          10,
          x.c,
          ...Array.from({ length: 5 }, (_, i) => x.c + i + 1).filter((c) => c <= 2048),
        ]),
      ].sort((a, b) => a - b)
    : [1]
  return channels.map((c) =>
    rates.map((lambda) => {
      const candidate = { ...x, model, c, lambda }
      if (!quickSchema.safeParse(candidate).success)
        return { input: candidate, state: 'invalid', values: { Wq: null, Lq: null, W: null, L: null } }
      const { stable, Wq, Lq, W, L } = compute(candidate, true).result
      return { input: candidate, state: stable ? 'ok' : 'unstable', values: { Wq, Lq, W, L } }
    }),
  )
}
