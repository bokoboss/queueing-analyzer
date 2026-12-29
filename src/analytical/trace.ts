import { step, type TraceStep } from '../trace'
import type { QuickInput } from './schema'
import type { Calculation } from './engine'

function ratio(num: number, den: number, rho: number) {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num / den !== rho) return String(rho)
  let a = num
  let b = den
  while (b) [a, b] = [b, a % b]
  return num / a + '/' + den / a
}

function iterationSample(values: number[]) {
  const ids =
    values.length > 12 ? [0, 1, 2, 3, -1, values.length - 2, values.length - 1] : values.map((_, i) => i)
  return ids.map((i) => (i === -1 ? '…' : i + '=' + values[i])).join(', ')
}

export function traceResult(runId: string, x: QuickInput, calc: Calculation) {
  const { result: r, loss: f, unlimited: u, md, erlang: e, slack } = calc
  const { mu, lambda: l, capacity, c, rho, scope } = r
  const { service: s, K, unit } = x
  const perHour = unit + '/h'
  const out: TraceStep[] = []
  const sourceRefs = r.references.map((v) => v.split(' ')[0])
  const operands = {
    model: x.model,
    lambda_in: x.lambda,
    lambda: l,
    service_s: s,
    mu,
    c,
    c_in: x.c,
    spare: calc.spare,
    slack,
    unit,
    routing: x.independent ? 'split' : 'shared',
    ...(x.enteredRate !== undefined && { mu_in: x.enteredRate }),
    ...(f && { K }),
    ...(x.model === 'M/G/1' && { sd_s: x.sd }),
  }
  const add = (
    id: string,
    value: number | null,
    units: string,
    th: string,
    en: string,
    expression: string,
    substitution: string,
    dependencies: string[],
    noteTh = '',
    noteEn = '',
    extra: TraceStep['operands'] = {},
  ) => {
    out.push(
      step(runId, id, units, value, expression, substitution, th, en, {
        dependencies,
        sourceRefs,
        operands: { ...operands, ...extra },
        warnings: r.warnings,
        noteTh,
        noteEn,
        scope: r.model + ' · ' + scope,
      }),
    )
  }

  add(
    'lambda',
    l,
    perHour,
    'อัตรามาถึงที่ใช้',
    'Modeled arrival rate',
    x.independent ? '\\lambda=\\lambda_{\\rm in}/c_{\\rm in}' : '\\lambda=\\lambda_{\\rm in}',
    x.independent ? x.lambda + ' / ' + x.c : String(l),
    [],
    r.assumptionTh,
    r.assumptionEn,
  )
  if (x.enteredRate !== undefined) {
    add(
      'serviceInput',
      s,
      's',
      'เวลาเฉลี่ยจากอัตราที่ป้อน',
      'Mean service from entered rate',
      'E[S_s]=3600/\\mu_{\\mathrm{in}}',
      '3600 / ' + x.enteredRate,
      [],
    )
    add(
      'mu',
      mu,
      perHour,
      'อัตราบริการต่อช่อง',
      'Service rate per server',
      '\\mu=\\mu_{\\mathrm{in}}',
      String(x.enteredRate),
      ['serviceInput'],
      'ใช้อัตรารายชั่วโมงที่ป้อนโดยตรงเพื่อรักษาความละเอียด',
      'Use the entered hourly rate directly to retain precision.',
    )
  } else {
    add(
      'mu',
      mu,
      perHour,
      'อัตราบริการต่อช่อง',
      'Service rate per server',
      '\\mu=3600/E[S_{s}]',
      '3600 / ' + s,
      [],
      'หารจำนวนวินาทีในหนึ่งชั่วโมงด้วยเวลาบริการเฉลี่ย',
      'Seconds per hour divided by mean service seconds.',
    )
  }
  add('capacity', capacity, perHour, 'กำลังบริการตามทฤษฎี', 'Nominal capacity', 'C_0=c\\mu', c + ' × ' + mu, [
    'mu',
  ])
  const diff =
    x.enteredRate === undefined
      ? '(' + x.c + ' × 3600 − ' + x.lambda + ' × ' + s + ') / ' + s
      : x.c + ' × ' + x.enteredRate + ' − ' + x.lambda
  add(
    'spare',
    calc.spare,
    perHour,
    'ผลต่างกำลังบริการกับอัตรามาถึง',
    'Capacity minus offered arrivals',
    x.independent ? '\\Delta=(c_{in}\\mu-\\lambda_{in})/c_{in}' : '\\Delta=c\\mu-\\lambda',
    x.independent ? '(' + diff + ') / ' + x.c : diff,
    ['lambda', 'capacity'],
    'หาผลต่างจากข้อมูลทศนิยมก่อนแปลงหน่วย ถือว่าเท่ากันเมื่ออัตราที่ป้อนตรงกับกำลังรวมที่แสดงได้เต็มความละเอียด',
    'Subtract using the original decimal inputs. A demand equal to the representable full-precision capacity is treated as critical.',
  )
  const loadFraction = ratio(l, capacity, rho)
  add(
    'rho',
    rho,
    'ratio',
    'อัตราส่วนความต้องการต่อกำลังบริการ',
    'Offered load per server',
    '\\rho=\\lambda/(c\\mu)',
    l + '/' + capacity + ' = ' + loadFraction,
    ['lambda', 'capacity', 'spare'],
    f ? 'ค่านี้อาจเกินหนึ่งได้เมื่อมีการปฏิเสธการเข้า' : 'ระบบไม่จำกัดความจุต้องมี ρ < 1',
    f
      ? 'This ratio can exceed one when arrivals are rejected.'
      : 'Infinite-capacity stability requires ρ < 1.',
  )
  if (!r.stable) {
    add(
      'Wq',
      null,
      's',
      'ไม่มีค่าเฉลี่ยที่สภาวะคงตัว',
      'No stationary mean',
      '\\lambda \\geq c\\mu',
      l + ' ≥ ' + capacity + ' → Wq',
      ['rho'],
      'ตรวจจำนวนช่องเพิ่มในตารางความไว หรือจำลองการระบายคิวตามเวลาจริง',
      'Review the sensitivity grid or use simulation to evaluate a bounded demand period.',
    )
    return out
  }
  const weights = f ?? u
  if (weights && l > 0) {
    const last = weights.logWeights.length - 1
    add(
      'logWeight',
      weights.logWeights[last],
      'ln',
      'น้ำหนักลอการิทึมของสถานะสุดท้ายที่คำนวณ',
      'Last computed log weight',
      '\\ell_0=0,\\quad \\ell_n=\\ell_{n-1}+\\ln\\frac{\\lambda}{\\min(n,c)\\mu}',
      'n=1…' +
        last +
        ', ln(' +
        l +
        ' / (min(n,' +
        c +
        ') × ' +
        mu +
        ')), n: ' +
        iterationSample(weights.logWeights),
      ['rho'],
      'คำนวณทุกสถานะในช่วงที่ระบุ ดูชุดค่าดิบครบในไฟล์ JSON และ XLSX',
      'Every state in the specified range is evaluated. Full series in JSON and XLSX.',
    )
    add(
      'norm',
      weights.normalizer,
      'ratio',
      'ผลรวมน้ำหนักหลังปรับสเกล',
      'Scaled normalizer',
      f
        ? 'Z=\\sum_{n=0}^{K} \\exp(\\ell_n-b),\\ b=\\max \\ell_n'
        : 'Z=\\sum_{n=0}^{c-1} \\exp(\\ell_n-b)+\\exp(\\ell_c-b)/(1-\\rho),\\ b=\\max \\ell_n',
      'b=' +
        weights.shift +
        ', Σ exp(ln w − b), ' +
        (f
          ? 'n=0…' + K
          : 'n=0…' + (c - 1) + ' + exp(' + weights.logWeights[c] + ' − ' + weights.shift + ') / ' + slack),
      ['logWeight'],
    )
    add(
      'P0',
      r.P0,
      'prob.',
      'โอกาสที่ระบบว่าง',
      'Empty system',
      'P_0=\\exp(-b)/Z',
      'exp(−' + weights.shift + ') / ' + weights.normalizer,
      ['norm'],
    )
  } else {
    add('P0', r.P0, 'prob.', 'โอกาสที่ระบบว่าง', 'Empty system', 'P_0=1-\\rho', '1 − ' + rho, ['rho'])
  }

  if (f) {
    const normal = l > 0 ? 'norm' : 'P0'
    add(
      'Pblock',
      f.Pblock,
      'prob.',
      'โอกาสถูกปฏิเสธเมื่อเต็ม',
      'Rejection at capacity',
      'P_{\\rm block}=P_K',
      l ? 'exp(' + f.logWeights[K] + ' − ' + f.shift + ') / ' + f.normalizer : 'λ=0, P(N=' + K + ')=0',
      [normal],
      'K รวมผู้รับบริการ การปฏิเสธไม่มีแถวรอด้านนอก',
      'K includes service. Rejected arrivals do not queue upstream.',
    )
    add(
      'admitted',
      f.admitted,
      'prob.',
      'โอกาสรับเข้าระบบ',
      'Admission probability',
      'P_A=\\sum_{n=0}^{K-1}P_n=1-P_K',
      'Σ Pn, n=0…' + (K - 1) + ' ≡ 1 − ' + f.Pblock,
      ['Pblock'],
    )
    add(
      'Pwait',
      f.Pwait,
      'prob.',
      'โอกาสรอในกลุ่มที่รับเข้า',
      'Wait conditional on admission',
      'P_{\\rm wait}=\\frac{\\sum_{n=c}^{K-1}P_n}{P_A}',
      (c === K ? '0' : '(Σ Pn, n=' + c + '…' + (K - 1) + ')') + ' / ' + f.admitted,
      ['admitted'],
    )
    add(
      'throughput',
      f.throughput,
      perHour,
      'อัตรารับเข้าจริง',
      'Effective throughput',
      '\\lambda_e=\\lambda P_A',
      l + ' × ' + f.admitted,
      ['admitted', 'lambda'],
    )
    add(
      'busy',
      f.busy,
      unit,
      'จำนวนเฉลี่ยที่กำลังรับบริการ',
      'Mean in service',
      'B=\\sum_{n=0}^{K}\\min(n,c)P_n',
      'Σ min(n,' + c + ') × Pn, n=0…' + K,
      [normal],
    )
    add(
      'flowCheck',
      mu * f.busy,
      perHour,
      'ตรวจอัตราออกจากจำนวนที่รับบริการ',
      'Departure flow check',
      '\\mu B=\\lambda_e',
      mu + ' × ' + f.busy + ' ≈ ' + f.throughput,
      ['mu', 'busy', 'throughput'],
    )
    add(
      'utilization',
      f.utilization,
      'ratio',
      'สัดส่วนช่องที่ให้บริการจริง',
      'Mean busy fraction',
      'U=B/c',
      f.busy + ' / ' + c,
      ['busy'],
    )
    add(
      'Lq',
      r.Lq,
      unit,
      'จำนวนเฉลี่ยที่รอ',
      'Mean waiting population',
      'L_q=\\sum_{n=0}^{K}(n-c)^+ P_n',
      'Σ max(0,n − ' + c + ') × Pn, n=0…' + K,
      [normal],
    )
    add(
      'L',
      r.L,
      unit,
      'จำนวนเฉลี่ยในระบบ',
      'Mean system population',
      'L=\\sum_{n=0}^{K} nP_n',
      'Σ n × Pn, n=0…' + K,
      [normal],
    )
    add(
      'Wq',
      r.Wq,
      's',
      'เวลารอเฉลี่ยของผู้ที่รับเข้า',
      'Mean wait for admitted arrivals',
      l ? 'W_q=3600 L_q/\\lambda_e' : 'W_q(0)=0',
      l ? '3600 × ' + r.Lq + ' / ' + f.throughput : 'λ=0, Wq=0',
      ['Lq', 'throughput'],
    )
    add(
      'W',
      r.W,
      's',
      'เวลาในระบบเฉลี่ยของผู้ที่รับเข้า',
      'Mean time in system if admitted',
      l ? 'W=3600 L/\\lambda_e' : 'W(0)=E[S_s]',
      l ? '3600 × ' + r.L + ' / ' + f.throughput : 'λ=0, W=' + s,
      ['L', 'throughput'],
    )
  } else {
    add('throughput', l, perHour, 'อัตราผ่านระบบ', 'Effective throughput', '\\lambda_e=\\lambda', String(l), [
      'rho',
    ])
    add('utilization', rho, 'ratio', 'สัดส่วนเวลาที่ช่องให้บริการ', 'Mean busy fraction', 'U=\\rho', String(rho), [
      'rho',
    ])
    if (e) {
      add('a', l / mu, 'Erlang', 'ปริมาณงานที่เสนอ', 'Offered load', 'a=\\lambda/\\mu', l + ' / ' + mu, [
        'lambda',
        'mu',
      ])
      add(
        'B',
        e.steps[c],
        'ratio',
        'ค่าช่วยคำนวณ Erlang B',
        'Erlang B intermediate',
        'B_0=1,\\quad B_i=\\frac{aB_{i-1}}{i+aB_{i-1}}',
        'a=' + l / mu + ', i=1…' + c + ', i: ' + iterationSample(e.steps),
        ['a'],
        'ใช้หา Erlang C เท่านั้น ไม่ใช่การปฏิเสธรถในระบบนี้',
        'Used to obtain Erlang C. Arrivals are never rejected in this model.',
      )
      add(
        'Pwait',
        e.C,
        'prob.',
        'โอกาสต้องรอ (Erlang C)',
        'Probability of delay (Erlang C)',
        'C=\\frac{B_c}{1-\\rho+\\rho B_c}',
        e.steps[c] +
          ' / (' +
          slack +
          ' + ' +
          rho +
          ' × ' +
          e.steps[c] +
          ')' +
          (c === 1 ? ' = ' + loadFraction : ''),
        ['B', 'rho'],
      )
      add(
        'Wq',
        r.Wq,
        's',
        'เวลารอเฉลี่ยก่อนเริ่มบริการ',
        'Mean waiting time',
        'W_q=\\frac{C}{c\\mu-\\lambda}\\times3600',
        '(' +
          (c === 1 ? loadFraction : e.C) +
          ')/(' +
          (slack < 0.0005 ? calc.spare : capacity + '−' + l) +
          ') h × 3600 s/h',
        ['Pwait', 'capacity', 'spare'],
        c === 1
          ? 'เวลาบริการแบบเอ็กซ์โพเนนเชียลมีโมเมนต์อันดับสองเป็นสองเท่าของแบบคงที่ที่มีค่าเฉลี่ยเท่ากัน จึงรอนานเป็นสองเท่าเมื่ออัตรามาถึงเป็นปัวซง'
          : 'รวมผู้ที่ไม่ต้องรอในการหาเวลาเฉลี่ย',
        c === 1
          ? 'Exponential service has twice the second moment of constant service with the same mean, hence twice the mean wait for identical Poisson input.'
          : 'Includes zero waits.',
      )
    } else {
      const sd = x.model === 'M/D/1' ? 0 : x.sd
      add(
        'Pwait',
        rho,
        'prob.',
        'โอกาสมาถึงขณะช่องไม่ว่าง',
        'Arriving to a busy server',
        'P_{\\rm wait}=\\rho',
        String(rho),
        ['rho'],
      )
      add(
        'secondMoment',
        calc.secondMoment!,
        'h²',
        'โมเมนต์อันดับสองของเวลาบริการ',
        'Second moment of service time',
        'E[S_h^2]=(E[S_s]^2+\\sigma_s^2)/3600^2',
        '(' + s + '² + ' + sd + '²) / 3600²',
        ['mu'],
      )
      add(
        'Wq',
        r.Wq,
        's',
        'เวลารอเฉลี่ยก่อนเริ่มบริการ',
        'Mean waiting time',
        'W_q=\\frac{\\lambda E[S_h^2]}{2(1-\\rho)}\\times3600',
        l + ' × ' + calc.secondMoment + ' / (2 × ' + slack + ') h × 3600 s/h',
        ['secondMoment', 'rho'],
        sd === 0
          ? 'เวลาบริการคงที่ตัดความแปรปรวนออก จึงรอครึ่งหนึ่งของ M/M/1 ที่อัตราเดียวกัน การมาถึงแบบกลุ่มต้องใช้การจำลองตามเวลา'
          : 'ผลขึ้นกับทั้งค่าเฉลี่ยและความแปรปรวนของเวลาบริการ',
        sd === 0
          ? 'Constant service removes variance, halving the M/M/1 mean wait at the same rates. Use DES for platooned arrivals.'
          : 'Both mean and variance of service times affect the result.',
      )
    }
    add('W', r.W, 's', 'เวลาในระบบเฉลี่ย', 'Mean time in system', 'W=W_q+E[S_s]', r.Wq + ' + ' + s, [
      'Wq',
      'mu',
    ])
    add(
      'Lq',
      r.Lq,
      unit,
      'จำนวนเฉลี่ยที่รอ',
      'Mean waiting population',
      'L_q=\\lambda W_q/3600',
      l + ' × ' + r.Wq + ' / 3600',
      ['Wq', 'throughput'],
    )
    add(
      'L',
      r.L,
      unit,
      'จำนวนเฉลี่ยในระบบ',
      'Mean system population',
      'L=\\lambda W/3600',
      l + ' × ' + r.W + ' / 3600',
      ['W', 'throughput'],
    )
  }

  if (r.pn.length) {
    const dependencies = ['P0', ...(e ? ['Pwait'] : [])]
    if (md && l > 0) {
      add(
        'poisson',
        md.a[0],
        'prob.',
        'จำนวนมาถึงระหว่างบริการคงที่',
        'Arrivals during fixed service',
        'a_j=\\exp(-\\rho)\\rho^j/j!,\\quad u_j=\\sum_{k>j} a_k',
        'ρ=' + rho + ', a: ' + iterationSample(md.a) + ', u: ' + iterationSample(md.u),
        ['rho', 'secondMoment'],
      )
      dependencies.push('poisson')
    }
    const law = (f ?? u ?? md)!
    const systemMass = (n: number) => {
      if (!n || !l) return { equation: n ? 'P_n=0' : 'P(N=0)=P_0', value: n ? 'λ=0, n=' + n : 'P0 = ' + r.P0 }
      if (md) {
        return {
          equation: 'P_n=\\left((1-\\rho)a_n+\\sum_{j=1}^n u_jP_{n-j}\\right)/a_0',
          value: '(' + slack + ' × ' + md.a[n] + ' + Σ uⱼ P(' + n + ' − j), j=1…' + n + ') / ' + md.a[0],
        }
      }
      if (weights && (f || n < c)) {
        return {
          equation: 'P_n=\\exp(\\ell_n-b)/Z',
          value: 'exp(' + weights.logWeights[n] + ' − ' + weights.shift + ') / ' + weights.normalizer,
        }
      }
      return {
        equation: 'P_n=C(1-\\rho)\\rho^{n-c}',
        value: r.Pwait + ' × ' + slack + ' × ' + rho + '^(' + n + ' − ' + c + ')',
      }
    }
    const nMax = r.pn.length - 1
    const qMax = r.pq.length - 1
    const list = (p: number[]) => p.map((v, i) => i + '=' + v).join(', ')
    const tailLaw = (n: number) => {
      if (l === 0 || (f && n >= K)) return 'T_{' + n + '}=0'
      if (md) return 'T_n=\\frac{(1-\\rho)u_n+\\sum_{j>n}u_j+\\sum_{j=1}^n u_jT_{n-j}}{a_0},\\quad T_0=\\rho'
      if (f) return 'T_n=\\sum_{i=n+1}^{K}P_i'
      return n < c - 1 ? 'T_n=C+\\sum_{i=n+1}^{c-1}P_i' : 'T_n=C\\rho^{n+1-c}'
    }
    add(
      'pn',
      r.tail,
      'prob.',
      'โอกาสที่จำนวนในระบบเกินช่วงที่แสดง',
      'Probability above the last plotted state',
      'T_n=P(N>n),\\quad ' + tailLaw(nMax),
      'n: ' + list(r.pn) + ' | P(N>' + nMax + ')=' + r.tail,
      dependencies,
      'นับทุกคนหรือทุกคันในระบบ รวมผู้ที่กำลังรับบริการ',
      'Counts everyone in the system, including service.',
      { lastState: nMax },
    )
    for (const [n, probability] of r.pn.entries()) {
      const mass = systemMass(n)
      add(
        'pn.' + n,
        probability,
        'prob.',
        'โอกาสที่มีในระบบ ' + n,
        'System occupancy ' + n,
        mass.equation,
        'n=' + n + ' · ' + mass.value,
        dependencies,
        'รวมผู้รับบริการ',
        'Includes service.',
        { n },
      )
    }
    add(
      'pq',
      r.qTail,
      'prob.',
      'โอกาสที่จำนวนรอเกินช่วงที่แสดง',
      'Waiting count above the last plotted state',
      'Q=\\max(0,N-c),\\quad P(Q>q)=T_{q+c}',
      'c=' + c + ', q: ' + list(r.pq) + ' | P(Q>' + qMax + ')=T(' + (qMax + c) + ')=' + r.qTail,
      ['pn'],
      'รวมสถานะ N ≤ c เป็น Q = 0',
      'Pool N ≤ c into Q = 0.',
      { lastState: qMax },
    )
    for (const [q, probability] of r.pq.entries()) {
      const n = q + c
      const mass = systemMass(n)
      add(
        'pq.' + q,
        probability,
        'prob.',
        'โอกาสที่มีผู้รอ ' + q,
        'Waiting population ' + q,
        q === 0 ? 'P(Q=0)=\\sum_{i=0}^c P_i' : 'n=q+c,\\quad P(Q=q)=' + mass.equation,
        q === 0 ? 'Σ P(i), i=0…' + c : 'n=' + q + ' + ' + c + ' · ' + mass.value,
        q > 0 && n <= nMax ? ['pn.' + n] : ['pn'],
        'นับเฉพาะผู้รอ',
        'Excludes service.',
        { q, n },
      )
    }
    for (const q of r.quantiles) {
      const pct = Math.round(100 * q.p)
      const lower = law.cdf(q.N - 1)
      const upper = law.cdf(q.N)
      add(
        'N' + pct,
        q.N,
        unit,
        'จำนวนในระบบ P' + pct,
        'System count P' + pct,
        'N_p=\\min\\{n:F_N(n)\\ge p\\}',
        'p=' + q.p + ' · F(' + (q.N - 1) + ') ≈ ' + lower + ', F(' + q.N + ') ≈ ' + upper,
        ['pn'],
        'ฐานความน่าจะเป็น ณ เวลาสุ่มในสภาวะคงตัว ค่า CDF ที่ใกล้กันมากอาจแสดงเท่ากันจากขีดจำกัดความละเอียดเชิงตัวเลข',
        'Time-stationary occupancy distribution. Adjacent CDF values may appear equal at binary64 precision.',
        { p: q.p, n: q.N, previousCdf: lower, cdf: upper },
      )
      add(
        'Q' + pct,
        q.Q,
        unit,
        'จำนวนที่รอ P' + pct,
        'Waiting count P' + pct,
        'Q_p=\\max(0,N_p-c)',
        'max(0, ' + q.N + ' − ' + c + ')',
        ['N' + pct],
      )
    }
  }
  return out
}
