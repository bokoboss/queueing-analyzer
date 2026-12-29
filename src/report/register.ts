import type { TraceStep } from '../trace'
import { type Scenario, importMatches, rateAtImport } from '../domain'
import { RNG_NAME, streams } from '../des/random'
import { seconds, tick } from '../des/arrivals'
import type { Service, Component } from '../des/types'
import type { ReportContext, Table, Cell } from './types'
import { asCell, fields, fromObjects, scenarioOf, selectedSteps, table } from './types'

const inputUnits: Record<string, string> = {
  duration: 's',
  warmup: 's',
  drain: 's',
  mean: 's',
  min: 's',
  max: 's',
  mode: 's',
  sd: 's',
  cycle: 's',
  spacing: 's',
  offset: 's',
  start: 's',
  end: 's',
  remaining: 's',
  times: 's',
  rate: 'veh/h',
  backgroundRate: 'veh/h',
  count: 'veh',
  initialQueue: 'veh',
  group: 'veh',
  pitch: 'm/veh',
  storage: 'm',
  reserve: 'm',
  overhang: 'm',
  splitDistance: 'm',
  length: 'm',
  gap: 'm',
  distance: 'm',
  lossK: 'veh',
  lanes: 'lanes',
  c: 'servers',
  replications: 'runs',
  minRuns: 'runs',
  maxRuns: 'runs',
  precision: 'fraction',
}

/** Keep inactive editor settings in project JSON, separate from effective input parameters. */
function serviceInputs(data: Service | Component): unknown {
  const { kind, mean, sd, min, mode, max, values, weights } = data
  switch (kind) {
    case 'constant':
    case 'exponential':
      return { kind, mean }
    case 'gamma':
    case 'lognormal':
      return { kind, mean, sd }
    case 'uniform':
      return { kind, min, max }
    case 'triangular':
      return { kind, min, mode, max }
    case 'empirical':
      return { kind, values, weights }
    case 'mixture':
      return data.components.length
        ? { kind, weights, components: data.components.map(serviceInputs) }
        : { kind, values, weights }
  }
}

export function activeInputs(s: Scenario) {
  if (s.mode === 'quick') {
    const { model, K, sd, ...base } = s.quick
    return { model, ...base, ...(model.endsWith('/K') ? { K } : {}), ...(model === 'M/G/1' ? { sd } : {}) }
  }
  const { service, arrival, classes, laneSpecs, pitch, splitDistance, ...settings } = s.des
  const { kind, rate, count, group, cycle, spacing, offset, backgroundRate, times, classIds, periods } =
    arrival
  const demand =
    kind === 'platoon'
      ? { kind, group, cycle, spacing, offset, backgroundRate, periods }
      : kind === 'observed'
        ? { kind, times, classIds }
        : kind === 'profile'
          ? { kind, periods }
          : kind === 'fixed'
            ? { kind, count }
            : { kind, rate }
  return {
    arrival: demand,
    service: serviceInputs(service),
    ...settings,
    ...(settings.geometry === 'pitch' ? { pitch } : {}),
    ...(settings.queue === 'shared' && settings.lanes > 1 ? { splitDistance } : {}),
    classes: classes.map(({ service, ...c }) => ({
      ...c,
      ...(service ? { service: serviceInputs(service) } : {}),
    })),
    laneSpecs: laneSpecs.map(({ service, byClass, ...l }) => ({
      ...l,
      ...(service ? { service: serviceInputs(service) } : {}),
      ...(byClass
        ? { byClass: Object.fromEntries(Object.entries(byClass).map(([k, v]) => [k, serviceInputs(v)])) }
        : {}),
    })),
  }
}

export function inputTable(ctx: ReportContext): Table {
  const s = scenarioOf(ctx)
  const data = activeInputs(s)
  const rows = fields(data).map(([path, value]) => {
    const key = String(path)
      .replace(/\[\d+\]/g, '')
      .split('.')
      .at(-1)!
    let unit = inputUnits[key] || ''
    if (s.mode === 'quick') {
      if (key === 'lambda' || key === 'enteredRate') unit = s.quick.unit + '/h'
      if (key === 'service') unit = 's/' + s.quick.unit
      if (key === 'K') unit = s.quick.unit
    } else if (key === 'value') {
      const i = Number(String(path).match(/periods\[(\d+)\]/)?.[1])
      unit = s.des.arrival.periods[i]?.unit === 'count' ? 'veh' : 'veh/h'
    } else if (key === 'values') unit = 's'
    return [path, value, unit]
  })
  return table('Inputs', ['field', 'enteredValue', 'unit'], rows)
}

export function traceTable(steps: TraceStep[], name = 'CalculationSteps'): Table {
  return fromObjects(name, steps, [
    'runId',
    'stepId',
    'metricId',
    'scope',
    'methodVersion',
    'th',
    'en',
    'expression',
    'substitution',
    'operands',
    'unit',
    'rawValue',
    'displayValue',
    'noteTh',
    'noteEn',
    'dependencies',
    'sourceRefs',
    'eventRefs',
    'warnings',
  ])
}

export function comparisonTable(ctx: ReportContext) {
  return fromObjects('Comparison', ctx.comparison ?? [], [
    'name',
    'runId',
    'metric',
    'unit',
    'value',
    'delta',
    'percent',
    'assessment',
  ])
}

export function importedTable(s: Scenario) {
  const e = s.demandImport!
  return table(
    'Imported Demand',
    [
      'Row',
      'Start (source)',
      'End (source)',
      'Raw',
      'Unit',
      'Class',
      'Start (s)',
      'End (s)',
      'Allocated',
      'veh/h',
    ],
    e.rows.map((row) => [
      row[0],
      row[1],
      row[2],
      row[3],
      e.unit,
      row[4],
      row[5],
      row[6],
      row[7],
      rateAtImport(row, e.unit),
    ]),
  )
}

export function runMetadata(ctx: ReportContext) {
  const { run } = ctx,
    scenario = scenarioOf(ctx)
  const d = run.des,
    x = scenario.des
  return {
    method: d ? 'DES' : run.quick!.model,
    scope: d ? 'selected replication and separate across-run statistics' : run.quick!.scope,
    warnings: d?.warnings ?? run.quick?.warnings ?? [],
    ...(d
      ? {
          rng: RNG_NAME,
          streams,
          baseSeed: x.seed,
          replications: d.statistics.runs,
          phase: x.phase,
          random: d.statistics.random,
          tick_s: 0.001,
          window_s: '[0, ' + seconds(tick(x.duration)) + ')',
          warmup_s: seconds(tick(x.warmup)),
          drain_s: seconds(tick(x.drain)),
          eventOrder:
            'departures, lane availability, existing waiters, arrivals, final state. Ties use lane and vehicle IDs.',
          spill: 'strict X > effective storage, union over paths',
          waitSample:
            'admitted arrivals within measurement, including zero wait. Mean withheld if any start is unknown.',
        }
      : {}),
  }
}

export function sourceTable(ctx: ReportContext) {
  const s = scenarioOf(ctx)
  if (ctx.run.quick)
    return table(
      'Sources',
      ['field', 'value'],
      [
        ['quick.origin', s.quick.origin],
        ['quick.source', s.sources.quick ?? ''],
        ['criterion', s.criterion.source],
      ],
    )
  return table(
    'Sources',
    ['field', 'value'],
    [
      ['project', ctx.project.source],
      ['scenario', s.source],
      ['sourceType', s.sourceType],
      ['observedDate', s.observedDate],
      ['criterion', s.criterion.source],
      ...Object.entries(s.sources).filter(([k]) => k !== 'quick'),
      ...(s.demandImport
        ? [
            ['demand.file', s.demandImport.file],
            ['demand.sheet', s.demandImport.sheet],
            ['demand.gate', s.demandImport.gate + ' / ' + s.demandImport.direction],
            ['demand.origin', s.demandImport.origin],
            ['demand.mapping', asCell(s.demandImport.mapping)],
            ['demand.split', s.demandImport.split],
            ['demand.rule', s.demandImport.kind],
            ['demand.matchesInputs', asCell(importMatches(s))],
            [
              'conversion',
              'veh/h = allocated count × 3600 / interval seconds. Rates stay in veh/h. Timestamps count once.',
            ],
          ]
        : []),
    ],
  )
}

export function symbolTable(ctx: ReportContext) {
  const en = ctx.en
  const { run } = ctx
  const unit = scenarioOf(ctx).quick.unit
  const rows: Cell[][] = run.des
    ? [
        ['t', 's', en ? 'Time relative to measurement start' : 'เวลาจากจุดเริ่มวัด'],
        ['Δt', 's', en ? 'Interval between consecutive states' : 'ระยะเวลาที่สถานะคงเดิม'],
        ['Q(t)', 'veh', en ? 'Vehicles waiting' : 'จำนวนรถรอ'],
        ['N(t)', 'veh', en ? 'Vehicles waiting and being served' : 'จำนวนรถรอรวมรถในตำแหน่งบริการ'],
        ['X(t)', 'm', en ? 'Occupied length measured from the stop position' : 'ระยะครอบครองจากตำแหน่งหยุดรถ'],
        ['S', 'm', en ? 'Effective storage to the boundary' : 'ระยะสะสมรถที่ใช้ได้ถึงแนวจำกัด'],
        ['Wq', 's', en ? 'Waiting time until service begins' : 'เวลารอจนเริ่มบริการ'],
        [
          'X > S',
          's',
          en ? 'Time in exceedance, union across lanes' : 'เวลารวมที่เกินพื้นที่ รวมช่วงทับซ้อนเพียงครั้งเดียว',
        ],
      ]
    : [
        ['λ', unit + '/h', en ? 'Offered arrivals' : 'อัตรามาถึง'],
        ['μ', unit + '/h', en ? 'Service rate per server' : 'อัตราบริการต่อช่อง'],
        ['c', '', en ? 'Parallel servers in model' : 'จำนวนช่องบริการในแบบจำลอง'],
        ['ρ', '', en ? 'Demand divided by nominal capacity' : 'อัตราส่วนความต้องการต่อความจุ'],
        ['P0', '', en ? 'Empty system probability' : 'ความน่าจะเป็นที่ระบบว่าง'],
        ['Lq, L', unit, en ? 'Mean waiting and system populations' : 'จำนวนเฉลี่ยในแถวรอและในระบบ'],
        ['Wq, W', 's', en ? 'Mean wait and system time' : 'เวลารอเฉลี่ยและเวลาในระบบเฉลี่ย'],
        ...(run.quick?.model.endsWith('/K')
          ? [
              ['K', unit, en ? 'Capacity including service' : 'ความจุรวมผู้รับบริการ'],
              ['PK', '', en ? 'Probability of blocking' : 'โอกาสที่ระบบเต็มและปฏิเสธผู้มาใหม่'],
            ]
          : []),
      ]
  return table('Symbols', en ? ['Symbol', 'Unit', 'Definition'] : ['ตัวแปร', 'หน่วย', 'ความหมาย'], rows)
}

export function referenceTable(ctx: ReportContext) {
  const refs = [
    ...new Set([...(ctx.run.quick?.references || []), ...selectedSteps(ctx).flatMap((t) => t.sourceRefs)]),
  ]
  return table(
    'References',
    ['No.', 'Source / method'],
    refs.map((s, i) => [i + 1, s]),
  )
}

export function vehicleTable(ctx: ReportContext) {
  const d = ctx.run.des!
  const data = fromObjects('Vehicle Records', d.vehicles, [
    'runId',
    'id',
    'classId',
    'length',
    'gap',
    'initial',
    'arrival',
    'queueEntry',
    'position',
    'lane',
    'start',
    'service',
    'interruptions',
    'departure',
    'wait',
    'total',
    'status',
    'beforeQ',
    'beforeN',
    'beforeX',
  ])
  const end = d.metrics.periods.at(-1)!.end
  data.headers.push('measurementWait_s')
  data.rows.forEach((row, i) => {
    const v = d.vehicles[i]
    row.push(!v.initial && v.arrival >= 0 && v.arrival < end && v.status !== 'rejected' ? v.wait : null)
  })
  return data
}

/** Common lossless source for workbook tabs and archived CSVs. */
export function* registers(ctx: ReportContext): Generator<Table> {
  const { project, run, comparison = [] } = ctx
  const { scenarios: _scenarios, ...meta } = project
  const s = scenarioOf(ctx)
  const { des: _des, quick: _quick, demandImport: _evidence, ...conditions } = s
  const steps = selectedSteps(ctx)
  const { des: d, quick: q } = run
  const values = ['field', 'value']
  yield table('Project', values, [...fields(meta), ...fields(conditions, 'scenario')])
  yield table('Run Metadata', values, [
    ['runId', run.runId],
    ['inputHash', run.inputHash],
    ['scenarioId', run.scenarioId],
    ['engineVersion', run.engineVersion],
    ['created', run.created],
    ['replication', d?.replication ?? null],
    ['seed', d?.metrics.seed ?? null],
    ['units', q ? 's, ' + q.unit + ', ' + q.unit + '/h' : 's, m, veh, veh/h'],
    ['rawValue', d ? 'Engine values on the simulation grid' : 'Engine values before display rounding'],
    ...Object.entries(runMetadata(ctx)).map(([k, v]) => [k, asCell(v)]),
    ['metricSelection', ctx.metric ?? null],
    ['sections', asCell(ctx.sections)],
    ['summary', asCell(!!ctx.summary)],
  ])
  yield inputTable(ctx)
  yield sourceTable(ctx)
  if (d && s.demandImport) yield importedTable(s)
  yield table('Assumptions', values, [
    ['model', q?.model ?? 'DES'],
    ['service', q?.assumptionEn ?? s.des.service.kind],
    ['demand', q ? 'Poisson' : s.des.arrival.kind],
    ['criterion', asCell(s.criterion)],
    [
      'measurement',
      d
        ? '[0, duration) in seconds, grouped events, departures first'
        : 'Stationary distribution when applicable',
    ],
    [
      'storage',
      d
        ? s.des.lossK
          ? 'Explicit loss system'
          : 'Virtual upstream queue'
        : 'Physical spillback outside analytical model',
    ],
    ['validation', 'FIELD VALIDATION PENDING'],
  ])
  yield symbolTable(ctx)
  yield traceTable(steps)
  yield fromObjects('TraceIndex', steps, [
    'stepId',
    'metricId',
    'scope',
    'dependencies',
    'sourceRefs',
    'eventRefs',
  ])
  yield fromObjects('Results', steps, ['metricId', 'rawValue', 'displayValue', 'unit', 'scope'])
  if (d) {
    const m = d.metrics
    yield ['profile', 'platoon'].includes(s.des.arrival.kind) && s.des.arrival.periods.length
      ? fromObjects('Demand Profile', s.des.arrival.periods, ['start', 'end', 'kind', 'unit', 'value'])
      : table(
          'Demand Profile',
          values,
          fields(activeInputs(s)).filter(([k]) => String(k).startsWith('arrival.')),
        )
    yield table(
      'Service Parameters',
      values,
      fields(activeInputs(s)).filter(([k]) => /^(service|laneSpecs|classes|closures)/.test(String(k))),
    )
    yield table(
      'Simulation Results',
      values,
      Object.entries(m)
        .filter(([, v]) => typeof v !== 'object' || v === null)
        .map(([k, v]) => [k, v]),
    )
    yield vehicleTable(ctx)
    yield fromObjects('Events', d.events, ['id', 'time', 'kind', 'vehicleId', 'lane'])
    yield fromObjects('Queue History', d.history, [
      'time',
      'end',
      'q',
      'n',
      'busy',
      'x',
      'excess',
      'overflow',
      'upstream',
      'waitingLength',
      'arrivals',
      'departures',
      'rejected',
      'lanes',
    ])
    yield fromObjects('Wait Histogram', d.distributions.waits, ['start', 'end', 'count'])
    yield fromObjects('Peak Survival', d.distributions.survival, ['x', 'above', 'percent'])
    yield fromObjects('Period Results', m.periods, [
      'start',
      'end',
      'initial',
      'arrivals',
      'departures',
      'rejected',
      'residual',
      'peakQ',
      'peakM',
      'exceed',
    ])
    yield fromObjects('Lanes', m.lanes, [
      'lane',
      'name',
      'storage',
      'open',
      'working',
      'utilization',
      'peakQ',
      'meanQ',
      'departures',
      'peakM',
      'peakExcess',
      'maxRatio',
      'exceed',
      'fraction',
      'episodes',
      'longest',
      'meanDuration',
      'first',
    ])
    yield fromObjects(
      'Storage Assessment',
      [
        { ...m.spill, storage: m.lanes.some((l) => l.storage !== m.storage) ? null : m.storage },
        ...m.boundaries,
      ],
      [
        'name',
        'storage',
        'peakM',
        'peakExcess',
        'maxRatio',
        'exceed',
        'fraction',
        'episodes',
        'longest',
        'meanDuration',
        'first',
      ],
    )
    yield fromObjects('Spillback Events', d.intervals, ['start', 'end', 'duration'])
    yield table(
      'Exceedance',
      ['scope', 'start', 'end', 'duration'],
      [...m.lanes, ...m.boundaries].flatMap((b) =>
        b.intervals.map((i) => [b.name, i.start, i.end, i.duration]),
      ),
    )
    yield table('Statistical Analysis', values, [
      ...fields(d.statistics),
      ...fields({
        timeQ: m.timeQ,
        timeN: m.timeN,
        timeX: m.timeX,
        arrivalQ: m.arrivalQ,
        arrivalX: m.arrivalX,
        wait: m.wait,
      }),
    ])
    yield fromObjects('Replications', d.summaries, [
      'replication',
      'seed',
      'arrivals',
      'departures',
      'rejected',
      'residual',
      'censored',
      'clearance',
      'meanWait',
      'meanQ',
      'peakQ',
      'peakN',
      'peakM',
      'peakExcess',
      'exceed',
      'fraction',
      'episodes',
      'p95',
      'excessVehicleSeconds',
    ])
  }
  if (q) {
    const { trace: _trace, recurrence, ...result } = q
    yield table('Analytical Results', values, fields(result))
    if (recurrence?.length)
      yield table(
        'Recurrence',
        ['series', 'i', 'value'],
        recurrence.flatMap((series) => series.values.map((value, i) => [series.series, i, value])),
      )
    yield table('Service Parameters', values, [
      ['model', q.model],
      ['mean_s', s.quick.service],
      ['mu_per_hour', q.mu],
      ['c', q.c],
      ['direct_entry_per_hour', s.quick.enteredRate ?? null],
    ])
  }
  yield comparisonTable(ctx)
  if (comparison.length) {
    yield fromObjects('Comparison QA', comparison, [
      'name',
      'runId',
      'inputHash',
      'created',
      'testValue',
      'ci',
      'reason',
      'summary',
    ])
    const evidence = comparison.flatMap((row) => (row.pairedBaseline ? [row, row.pairedBaseline] : [row]))
    yield table(
      'Alternatives',
      ['runId', 'field', 'value'],
      evidence.flatMap((row) => {
        const { des: _des, quick: _quick, demandImport: _evidence, ...meta } = row.scenario
        return [...fields(meta), ...fields(activeInputs(row.scenario))].map((r) => [row.runId, ...r])
      }),
    )
    yield traceTable(
      evidence.flatMap((r) => r.trace ?? []),
      'Comparison Steps',
    )
  }
  yield table('Verification', values, [
    ['run', run.runId],
    ['steps', steps.length],
    ['warnings', asCell(d?.warnings ?? q?.warnings)],
    ['status', 'FIELD VALIDATION PENDING'],
    ['release', 'Pending review'],
  ])
  yield referenceTable(ctx)
}
