import { memo, type Ref } from 'react'
import { Car, CircleCheck, Clock3, Info, Ruler, Timer, TriangleAlert } from 'lucide-react'
import { timeLabel, type Scenario } from './domain'
import { tick } from './des/clock'
import { type DesResult, type HistoryRow } from './des/types'
import { display } from './trace'
import { translate, type Translate } from './ui'
import { metres, um } from './des/scheduler'

type SummaryProps = {
  s: Scenario
  r: DesResult
  en: boolean
  inspect: (id: string) => void
}

function duration(time: number, t: Translate) {
  const ms = tick(time)
  const mins = Math.floor(ms / 60000)
  const secs = (ms % 60000) / 1000
  return [mins && display(mins) + t(' นาที', ' min'), (secs || !mins) && display(secs) + t(' วินาที', ' s')]
    .filter(Boolean)
    .join(' ')
}

function laneName(lane: number, s: Scenario, t: Translate) {
  if (lane) return t('ช่อง ', 'Lane ') + lane
  return s.des.queue === 'shared' ? t('แถวร่วม', 'Shared queue') : t('แถวที่ยังไม่มีช่อง', 'Unassigned queue')
}

// The longest queue and the largest overrun need not share a lane or a timestamp.
function verdict(r: DesResult, s: Scenario, t: Translate) {
  const m = r.metrics
  const len = (value: number) => display(value, 6) + t(' เมตร', ' m')
  const storage = m.lanes[0].storage
  const varied = m.lanes.some((l) => l.storage !== storage)
  const empty = !m.arrivals && !m.initial
  const over = m.peakExcess > 0
  const limit = m.lanes.some((l) => l.peakM === l.storage && l.peakM > 0)
  let title: string
  if (empty) title = t('ยังประเมินพื้นที่ไม่ได้', 'No traffic to assess')
  else if (over) title = t('แถวรถเกินพื้นที่ ', 'Queue exceeded space by ') + len(m.peakExcess)
  else if (m.rejected)
    title = t('รับรถเพิ่มไม่ได้ ', 'Vehicles turned away · ') + display(m.rejected) + t(' คัน', '')
  else if (limit) title = t('แถวรถเต็มพื้นที่พอดี', 'Queue reached the limit')
  else if (varied) title = t('ไม่มีแถวล้นพื้นที่', 'All queues stayed within their limits')
  else title = t('พื้นที่เหลือ ', 'Space left · ') + len(metres(um(storage) - um(m.peakM)))

  const notes: string[] = []
  if (empty)
    notes.push(
      t(
        'ไม่มีรถมาใหม่หรือรถค้างเดิม ลองตรวจยอดรถและช่วงเวลาอีกครั้ง',
        'No arrivals or vehicles at the start. Check the count and time window.',
      ),
    )
  if (m.initial)
    notes.push(t('เริ่มช่วงวัดด้วยรถ ', 'Vehicles at the start · ') + display(m.initial) + t(' คัน', ''))
  if (varied && over) {
    const worst = m.lanes.find((l) => l.peakExcess === m.peakExcess)!
    notes.push(
      t('ล้นมากที่สุดที่', 'Largest overrun in ') +
        laneName(worst.lane, s, t) +
        t(' ใช้ระยะ ', ' · ') +
        len(worst.peakM) +
        t(' จากพื้นที่ ', ' occupied, ') +
        len(worst.storage) +
        t('', ' available'),
    )
  }
  if (m.rejected && over)
    notes.push(t('รับรถเพิ่มไม่ได้ ', 'Vehicles turned away · ') + display(m.rejected) + t(' คัน', ''))
  return { title, notes, storage, varied, over, empty, limit }
}

export function ResultSummary({ r, s, en, inspect }: SummaryProps) {
  const t = translate(en)
  const m = r.metrics
  const { title, notes, storage, varied, over, empty, limit } = verdict(r, s, t)
  const noWait = !m.arrivals
    ? t('ไม่มีรถใหม่', 'No arrivals')
    : m.arrivals === m.rejected
      ? t('ไม่มีรถที่รับเข้า', 'None admitted')
      : t('ข้อมูลไม่ครบ', 'Incomplete')
  const cards = [
    { icon: Car, label: t('รถที่มาถึง', 'Arrivals'), n: m.arrivals, unit: t('คัน', 'veh'), id: 'arrivals' },
    { icon: Timer, label: t('รอเฉลี่ยต่อคัน', 'Mean wait'), n: m.meanWait, unit: t('วินาที', 's'), id: 'meanWait' },
    {
      icon: Clock3,
      label: t('เกินพื้นที่รวม', 'Time over limit'),
      n: m.exceed / 60,
      unit: t('นาที', 'min'),
      id: 'exceedMinutes',
    },
  ]
  const tone = over || m.rejected ? 'over' : empty || limit || r.warnings.length ? 'review' : 'fits'
  const Icon = tone === 'over' ? TriangleAlert : tone === 'review' ? Info : CircleCheck
  return (
    <section
      className={'panel result-summary ' + (r.statistics.random ? 'selected-run' : tone)}
      aria-label={t('ผลตลอดช่วงวัด', 'Measurement period')}
    >
      <div className="result-headline">
        <Icon aria-hidden="true" />
        <div>
          {r.statistics.random ? (
            <h3>
              {t('รอบที่ ', 'Run ')}
              {r.replication} · {title}
            </h3>
          ) : (
            <h2>{title}</h2>
          )}
          {!empty && (
            <button className="result-length" data-testid="metric-peakM" onClick={() => inspect('peakM')}>
              <span>
                {t('ใช้ระยะสูงสุด ', 'Peak length ')}
                <strong>{display(m.peakM, 6)}</strong>
                {t(' เมตร', ' m')}
                {varied
                  ? t(' · แต่ละแถวมีพื้นที่ต่างกัน', ' · Limits vary by queue')
                  : t(' จาก ', ' of ') + display(storage, 6) + t(' เมตร', ' m')}
                {t(' ในช่วง ', ' over ')}
                {duration(s.des.duration, t)}
              </span>
            </button>
          )}
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      </div>
      {!empty && (
        <div className="result-cards">
          {cards.map(({ icon: Symbol, label, n, unit, id }) => (
            <button key={id} data-testid={'metric-' + id} onClick={() => inspect(id)}>
              <span>
                <Symbol aria-hidden="true" />
                {label}
              </span>
              <span>
                {n == null ? (
                  <strong className="missing">{noWait}</strong>
                ) : (
                  <>
                    <strong className={id === 'exceedMinutes' && over ? 'warn' : ''}>{display(n)}</strong>{' '}
                    {unit}
                  </>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export const PeakExplanation = memo(function PeakExplanation({
  r,
  s,
  en,
  peak,
  inspect,
  section,
}: SummaryProps & { peak: HistoryRow; section: Ref<HTMLDetailsElement> }) {
  const m = r.metrics
  if (!m.initial && !m.arrivals) return null
  const t = translate(en)
  const lane = peak.lanes.find((l) => l.x === peak.x)!
  const count = lane.q + Number(lane.serving != null)
  // Use the same rounded pitch, body lengths, gaps and offsets as the calculation trace.
  const op = r.trace.find((step) => step.metricId === 'peakM')!.operands
  const sum =
    typeof op.pitch === 'number'
      ? display(count) + t(' คัน × ', ' veh × ') + display(op.pitch, 6) + t(' เมตรต่อคัน', ' m per vehicle')
      : t('ความยาวรถรวม ', 'Vehicle lengths ') +
        display(Number(op.lengths), 6) +
        t(' เมตร + ช่องว่าง ', ' m + gaps ') +
        display(Number(op.gaps), 6) +
        t(' เมตร', ' m')
  const offset = Number(op.offset)
  const correction =
    offset > 0
      ? t(' + ระยะถึงจุดแยก ', ' + distance to split ') + display(offset, 6) + t(' เมตร', ' m')
      : offset < 0
        ? t(' − ส่วนที่ยื่นพ้นแนวหยุด ', ' − overhang ') + display(-offset, 6) + t(' เมตร', ' m')
        : ''
  return (
    <details ref={section} className="panel replay-extra">
      <summary>
        <Ruler />
        {t('ระยะ ', 'How did the queue reach ')}
        {display(m.peakM, 6)}
        {t(' เมตรมาจากไหน', ' m?')}
      </summary>
      <div className="replay-extra-body">
        <p>
          {t('เวลา ', 'At ')}
          {timeLabel(s, peak.time)}
          {' · '}
          {peak.lanes.length > 1 && laneName(lane.lane, s, t) + ' · '}
          {t('มีรถรอ ', 'Waiting vehicles ')}
          {display(lane.q)}
          {t(' คัน', '')}
          {lane.serving != null && t(' และรถที่จุดบริการ 1 คัน', ' plus 1 at the gate')}
        </p>
        <strong>
          {sum}
          {correction} = {display(m.peakM, 6)}
          {t(' เมตร', ' m')}
        </strong>
        {peak.lanes.length > 1 && (
          <p>
            {t(
              'ใช้ระยะของแถวที่ยาวที่สุด ณ ขณะนั้น แต่ละแถวเทียบกับพื้นที่ของตัวเอง',
              'The longest individual queue determines the peak. Each queue has its own limit.',
            )}
          </p>
        )}
        {m.spill.first != null && (
          <p>
            {t('เกินพื้นที่ครั้งแรกเวลา ', 'First overflow at ')}
            {timeLabel(s, m.spill.first)}
            {t(' รวม ', ' · Episodes ')}
            {display(m.episodes)}
            {t(' ครั้ง นานที่สุด ', ' · Longest ')}
            {duration(m.spill.longest, t)}
            {t(' รวมเวลาล้นทั้งช่วง ', ' · Total over the period ')}
            {duration(m.exceed, t)}
          </p>
        )}
        <p>
          {t(
            'เวลารอนับจากรถมาถึงจนเริ่มรับบริการ เฉพาะรถที่รับเข้าในช่วงวัด เมื่อสิ้นช่วงมีรถค้าง ',
            'Wait runs from arrival to the start of service for vehicles admitted during the period. Vehicles still present at the end · ',
          )}
          {display(m.residual)}
          {t(' คัน', '')}
          {m.residual > 0 &&
            s.des.drain > 0 &&
            t(' ติดตามต่ออีกไม่เกิน ', ' · Follow-up up to ') + duration(s.des.drain, t)}
        </p>
        <button className="outline" onClick={() => inspect('peakM')}>
          {t('ดูสมการและที่มา', 'View formula and sources')}
        </button>
      </div>
    </details>
  )
})
