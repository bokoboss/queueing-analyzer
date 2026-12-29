import { step } from '../trace'
import type { Vehicle, Summary, DesResult } from './types'

/** Observed waits in the measurement cohort and empirical survival of peak length.
 * Neither series estimates a population distribution from animation samples.
 */
export function distributions(vehicles: Vehicle[], runs: Summary[]) {
  const bins = new Map<number, number>(),
    maxima = new Map<number, number>()
  for (const v of vehicles)
    if (!v.initial && v.arrival >= 0 && v.wait != null) {
      const x = Math.floor(v.wait)
      bins.set(x, (bins.get(x) ?? 0) + 1)
    }
  for (const r of runs) maxima.set(r.peakM, (maxima.get(r.peakM) ?? 0) + 1)
  const waits = [...bins]
    .sort((a, b) => a[0] - b[0])
    .map(([start, count]) => ({ start, end: start + 1, count }))
  let above = runs.length
  if (!maxima.has(0)) maxima.set(0, 0)
  const survival = [...maxima]
    .sort((a, b) => a[0] - b[0])
    .map(([x, count]) => {
      above -= count
      return { x, above, percent: (100 * above) / runs.length }
    })
  return { waits, survival }
}
export function distributionStep(r: DesResult, kind: 'wait' | 'risk', index: number) {
  const scope = 'DES · R' + r.replication
  if (kind === 'wait') {
    const { start, end, count } = r.distributions.waits[index]
    return step(
      r.runId,
      'waitBin',
      'veh',
      count,
      '\\sum_v\\mathbf{1}_{a\\le W_{q,v}<b}',
      start + ' ≤ Wq < ' + end + ' s',
      'จำนวนรถตามช่วงเวลารอ',
      'Waiting time histogram',
      {
        scope,
        operands: { start, end, count, observed: r.metrics.sampleSize },
        eventRefs: ['Vehicle Records · wait [' + start + ',' + end + ') s'],
        sourceRefs: ['QA2 DES v2.0 · docs/DES.md'],
        noteTh: 'นับเฉพาะรถที่เข้าช่วงวัดผลและทราบเวลาเริ่มบริการ รวมรถที่รอศูนย์วินาที',
        noteEn:
          'Measurement arrivals with a known start, including zero waits. Unresolved waits are excluded.',
      },
    )
  }
  const { x, above, percent } = r.distributions.survival[index]
  const runs = r.summaries.length
  return step(
    r.runId,
    'peakSurvival',
    '%',
    percent,
    '100\\sum_r\\mathbf{1}_{X_{max,r}>x}/R',
    'x = ' + x + ' m · 100 × ' + above + ' ÷ ' + runs,
    'สัดส่วนรอบที่ระยะสูงสุดเกินค่าที่เลือก',
    'Runs above selected length',
    {
      scope: 'DES · ' + runs + ' runs',
      operands: { x, above, runs },
      eventRefs: ['Replications · peakM > ' + x],
      sourceRefs: ['QA2 DES v2.0 · docs/DES.md'],
      noteTh: 'เทียบกับระยะเดียวทุกช่อง นับรอบที่เกิดอย่างน้อยครั้งเดียว กรณีกำหนดแน่นอนใช้บอกการเกิดเท่านั้น',
      noteEn:
        'One common threshold across all lanes. Each run counts once. Deterministic runs indicate occurrence only.',
    },
  )
}
