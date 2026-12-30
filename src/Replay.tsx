import { useCallback, useEffect, useId, useMemo, useRef, useState, memo, type ReactNode } from 'react'
import {
  Maximize2,
  Minimize2,
  Play,
  Pause,
  StepForward,
  StepBack,
  ZoomIn,
  ZoomOut,
  TriangleAlert,
  RotateCcw,
  ChartLine,
  ChevronsRight,
  Rows3,
  Calculator,
} from 'lucide-react'
import { timeLabel, type Scenario } from './domain'
import { seconds, tick } from './des/clock'
import type { DesResult, HistoryRow } from './des/types'
import { translate, Table, Pages, type Translate } from './ui'
import { paint, vehiclesAt } from './plan'
import { scenarioLabel } from './scenarioLabel'
import { snapshotStep, distributionStep } from './des'
import type { TraceStep } from './trace'
import { Charts } from './Charts'
import { display } from './trace'
import { ResultSummary, PeakExplanation } from './ResultSummary'
import './replay.css'

function warningText(key: string, t: Translate) {
  const message: Record<string, string> = {
    SPLIT_BLOCKING_OUT_OF_SCOPE: t(
      'รถยื่นขวางจุดแยก ต้องวิเคราะห์การกีดขวางเพิ่ม',
      'Split obstruction outside model scope',
    ),
    NO_ELIGIBLE_LANE: t('รถบางประเภทไม่มีช่องที่ใช้ได้', 'No eligible channel for one or more classes'),
    CLOSED_LANE_HOLD: t('มีรถรอช่องเปิด', 'Some vehicles held for reopening'),
    CENSORED: t(
      'ยังมีรถค้างเมื่อสิ้นการติดตาม ลองเพิ่มเวลาติดตามรถ',
      'Some vehicles remained at the follow-up limit. Try a longer follow-up.',
    ),
    FINITE_LOSS_SYSTEM: t(
      'เมื่อเต็ม รถที่มาเพิ่มจะเข้าไม่ได้และจะไม่ถูกนับในแถว',
      'Arrivals turned away when full are excluded from queue length.',
    ),
    NO_WAIT_SAMPLE: t('ไม่มีข้อมูลเวลารอครบถ้วน', 'No complete wait sample'),
    PILOT_ONLY: t('รอบนำร่อง ยังไม่ใช่ผลยืนยัน', 'Pilot runs only'),
    BELOW_MINIMUM_REPLICATIONS: t('จำนวนรอบต่ำกว่าขั้นต่ำที่กำหนด', 'Below specified minimum replications'),
    SPARSE_UPPER_TAIL: t(
      'จำนวนรอบยังน้อยสำหรับประเมินเหตุการณ์ที่เกิดไม่บ่อย',
      'Too few runs for a reliable estimate of rare events.',
    ),
    RISK_PRECISION_UNMET: t(
      'ยังประเมินโอกาสล้นได้ไม่แม่นยำตามเป้าหมาย',
      'Overflow risk has not reached the requested precision.',
    ),
    DETERMINISTIC_REPEATS: t(
      'ทำซ้ำกรณีคงที่ไม่เพิ่มหลักฐานทางสถิติ',
      'Deterministic repeats add no statistical information',
    ),
    PILOT_EXCEEDS_RUN_LIMIT: t('ผลนำร่องชี้ว่าจำนวนรอบเกินเพดาน', 'Pilot estimate exceeds run ceiling'),
    SERVICE_CLAMPED_1MS: t('เวลาบริการบางคันถูกจำกัดที่ 1 ms', 'Service truncated to 1 ms minimum'),
  }
  return message[key] ?? key
}
export function locate(rows: { time: number }[], time: number) {
  let low = 0,
    high = rows.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (rows[mid].time <= time) low = mid + 1
    else high = mid
  }
  return Math.max(low - 1, 0)
}
interface Props {
  r: DesResult
  s: Scenario
  en: boolean
  inspect: (id: string) => void
  rerun: (i: number) => void
  snapshotDetails: (h: TraceStep) => void
  sidePanel?: ReactNode
  comparisonPanel?: ReactNode
  trialPanel?: ReactNode
  onSampling?: () => void
}

const Overview = memo(function Overview({
  r,
  s,
  en,
  inspect,
  rerun,
  onSampling,
}: Omit<Props, 'snapshotDetails'>) {
  const t = translate(en)
  const st = r.statistics
  const warnings = r.warnings.filter((key) => key !== 'NO_WAIT_SAMPLE' || r.metrics.arrivals > 0)
  return (
    <>
      {st.random && (
        <section className="panel result-summary run-summary" data-testid="run-summary">
          <div className="result-headline">
            <div>
              <h2>
                {warnings.some((key) => key !== 'NO_WAIT_SAMPLE') && t('ผลเบื้องต้น · ', 'Preliminary · ')}
                {t('สรุปจาก ', 'Summary of ')}
                {display(st.runs)}
                {t(' รอบสุ่ม', st.runs === 1 ? ' run' : ' runs')}
              </h2>
              <p>{t('ระยะสูงสุดของแถวรถในแต่ละรอบ', 'Peak queue length per run')}</p>
            </div>
          </div>
          <div className="result-cards">
            <button onClick={() => inspect('peak.p50')}>
              <span>{t('ค่ากลาง P50', 'Median P50')}</span>
              <span>
                <strong>{display(st.peak.p50, 6)}</strong> {t('ม.', 'm')}
              </span>
            </button>
            <button onClick={() => inspect('peak.p95')}>
              <span>P95</span>
              <span>
                <strong>{display(st.peak.p95, 6)}</strong> {t('ม.', 'm')}
              </span>
            </button>
            <button onClick={() => inspect('risk')}>
              <span>
                {t('ล้น ', 'Overflow ')}
                {display(st.hits)}/{display(st.runs)}
              </span>
              <span>
                <strong>{display(st.risk! * 100, 2)}</strong>%
              </span>
            </button>
          </div>
        </section>
      )}
      {(st.random || warnings.length > 0) && (
        <section
          className={'result-notes notice' + (warnings.length ? ' warn' : '')}
          aria-label={t('ข้อควรรู้เกี่ยวกับผล', 'Interpreting the results')}
        >
          <div>
            {st.random && st.wilson && (
              <button onClick={() => inspect('wilson.1')}>
                {t('ช่วงความเชื่อมั่นของโอกาสล้น ', 'Overflow probability ')}
                (Wilson 95%) · {display(100 * st.wilson[0], 2)}–{display(100 * st.wilson[1], 2)}%
              </button>
            )}
            {warnings.length > 0 && (
              <p role="alert">
                {st.runs > 1 && t('ข้อสังเกตจากทุกรอบ · ', 'Warnings across all runs · ')}
                {warnings
                  .map(
                    (key) =>
                      warningText(key, t) +
                      (key === 'BELOW_MINIMUM_REPLICATIONS'
                        ? ' (' + display(s.des.minRuns) + t(' รอบ)', ' runs)')
                        : ''),
                  )
                  .join(' · ')}
              </p>
            )}
          </div>
          {st.random && onSampling && (
            <button className="outline" onClick={onSampling}>
              {t('ตั้งค่าการสุ่ม', 'Sampling settings')}
            </button>
          )}
        </section>
      )}
      {r.summaries.length > 1 && (
        <div className="panel sample-select spread">
          <strong>
            {t('ผลและผังของรอบที่', 'Results and plan for run')} {r.replication}
          </strong>
          <select
            aria-label={t('เลือกรอบจำลอง', 'Replication')}
            value={r.replication}
            onChange={(e) => rerun(+e.target.value)}
          >
            {[...r.summaries]
              .sort((a, b) => b.peakM - a.peakM)
              .map((a, k) => (
                <option key={a.replication} value={a.replication}>
                  #{k + 1} · {display(a.peakM)} m · {t('รอบ', 'Run')} {a.replication} · seed {a.seed}
                </option>
              ))}
          </select>
        </div>
      )}
      <ResultSummary s={s} r={r} en={en} inspect={inspect} />
    </>
  )
})

// Mount charts at their visible size. Do not render the full ledger during ordinary playback.
function Disclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="panel replay-extra" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  )
}

export function Replay({
  r,
  s,
  en,
  inspect,
  rerun,
  snapshotDetails,
  sidePanel,
  comparisonPanel,
  trialPanel,
  onSampling,
}: Props) {
  const m = r.metrics,
    d = s.des,
    t = translate(en)
  const [time, set] = useState(m.peakTime ?? 0),
    [playing, play] = useState(false),
    [speed, rate] = useState(1),
    [expanded, enlarge] = useState(false)
  const [zoom, scale] = useState(1),
    [pan, move] = useState(0),
    [animate, motion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const canvas = useRef<HTMLCanvasElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!expanded) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      enlarge(false)
      expandButton.current?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [expanded])
  const explanation = useRef<HTMLDetailsElement>(null)
  const instantId = useId()
  const showResult = useCallback(
    (id: string) => {
      play(false)
      const target = explanation.current
      if (id !== 'peakM' || !target) return inspect(id)
      target.open = true
      target.querySelector('summary')?.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'nearest' })
    },
    [inspect],
  )
  const history = r.history,
    i = locate(history, time),
    row = history[i],
    end = history.at(-1)!.time
  // The displayed instant must never precede the event already visible in the replay.
  const shownTime = Math.max(row.time, seconds(Math.floor(time * 1000)))
  const list = useMemo(() => vehiclesAt(row, r.vehicles, d), [row, r, d])
  const seek = (value: number) => {
    play(false)
    set(Math.min(end, Math.max(0, value)))
  }
  const showSnapshot = () => {
    play(false)
    snapshotDetails(snapshotStep(d, r, row))
  }
  useEffect(() => {
    if (!playing) return
    let frame = 0,
      last = performance.now()
    function advance(now: number) {
      const diff = Math.max(0, now - last)
      last = now
      set((prev) => Math.min(end, prev + (diff * speed) / 1000))
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, end])
  useEffect(() => {
    if (time >= end) play(false)
  }, [time, end])
  useEffect(() => {
    if (!canvas.current) return
    const el = canvas.current
    const draw = () =>
      paint(
        el,
        row,
        list,
        d,
        s.gateId,
        m.peakM,
        en,
        zoom,
        pan,
        playing && animate && speed <= 5 && i > 0 && row.departures > history[i - 1].departures
          ? Math.max(0, 1 - (time - row.time) / 0.38)
          : 0,
      )
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    return () => observer.disconnect()
  }, [row, list, d, s.gateId, m.peakM, en, zoom, pan, playing, animate, speed, time, i, history])
  const empty = !m.initial && !m.arrivals
  const atPeak = time === m.peakTime
  const charts = (
    <Charts
      point={(kind, index) => {
        play(false)
        snapshotDetails(distributionStep(r, kind, index))
      }}
      r={r}
      s={s}
      en={en}
      time={time}
      seek={seek}
      inspect={(id) => (id === 'snapshot' ? showSnapshot() : showResult(id))}
    />
  )
  return (
    <>
      <Overview r={r} s={s} en={en} inspect={showResult} rerun={rerun} onSampling={onSampling} />
      {comparisonPanel}
      <div className={sidePanel && !empty ? 'replay-pair' : 'replay-single'}>
        <section className={'panel scene' + (expanded ? ' expanded' : '')}>
          <div className="scene-top spread">
            <div className="row">
              <h2>
                {atPeak && !empty
                  ? t('ตอนแถวยาวที่สุด', 'Longest queue')
                  : t('ภาพ ณ เวลาที่เลือก', 'Selected instant')}
              </h2>
            </div>
            <div className="row tight">
              {row.excess > 0 ? (
                <button className="alert" onClick={showSnapshot}>
                  <TriangleAlert />
                  {t('เกินพื้นที่ ', 'Overflow ')}
                  {row.overflow} {t('คัน', 'veh')}
                </button>
              ) : (
                <small>
                  {!row.n
                    ? t('ไม่มีรถ', 'No vehicles')
                    : row.lanes.some((l) => l.x > 0 && l.x === l.storage)
                      ? t('เต็มพอดี', 'At limit')
                      : t('อยู่ในพื้นที่', 'Within storage')}
                </small>
              )}
              <button
                className="zoom"
                aria-label="Zoom out"
                disabled={zoom === 1}
                onClick={() => {
                  scale(Math.max(1, zoom / 1.5))
                  move(0)
                }}
              >
                <ZoomOut />
              </button>
              <button
                className="zoom"
                aria-label="Zoom in"
                disabled={zoom >= 10}
                onClick={() => scale(zoom * 1.5)}
              >
                <ZoomIn />
              </button>
              <button
                ref={expandButton}
                aria-label="Expand"
                aria-pressed={expanded}
                onClick={() => enlarge(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>
          </div>
          <div className="plan-scroll">
            <canvas
              role="img"
              aria-describedby={instantId}
              aria-label={'Q ' + row.q + ' · N ' + row.n + ' · X ' + row.x + ' m'}
              ref={canvas}
              style={{
                height:
                  Math.max(expanded ? 480 : 0, row.lanes.length > 1 ? 184 + row.lanes.length * 85 : 0) ||
                  undefined,
                touchAction: zoom === 1 ? 'pan-y' : 'none',
                cursor: zoom > 1 ? 'grab' : 'default',
              }}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                if (zoom > 1 && e.currentTarget.hasPointerCapture(e.pointerId))
                  move((v) =>
                    Math.max(
                      -e.currentTarget.offsetWidth * 0.55,
                      Math.min(v + e.movementX, e.currentTarget.offsetWidth * zoom * 0.8),
                    ),
                  )
              }}
            />
          </div>
          <div className="player row tight">
            <button
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => {
                if (time === end) set(0)
                play(!playing)
              }}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              aria-label="Previous event"
              disabled={time === 0}
              onClick={() => seek(time > row.time ? row.time : history[Math.max(i - 1, 0)].time)}
            >
              <StepBack />
            </button>
            <button
              aria-label="Next event"
              disabled={i >= history.length - 1}
              onClick={() => seek(history[Math.min(i + 1, history.length - 1)].time)}
            >
              <StepForward />
            </button>
            <time>{timeLabel(s, shownTime)}</time>
            <input
              aria-label={t('เวลาเล่น', 'Playback time')}
              aria-valuetext={timeLabel(s, shownTime)}
              type="range"
              min="0"
              max={end}
              step=".001"
              value={time}
              onChange={(e) => seek(+e.target.value)}
            />
            <span className="endtime">{timeLabel(s, end)}</span>
            <select aria-label={t('ความเร็ว', 'Speed')} value={speed} onChange={(e) => rate(+e.target.value)}>
              {[1, 5, 10, 60].map((x) => (
                <option key={x} value={x}>
                  {x}×
                </option>
              ))}
            </select>
          </div>
          <div className="replay-instant">
            <span id={instantId}>
              {t('รอ ', 'Waiting ')}
              <b>
                {display(row.q)}
                {t(' คัน', '')}
              </b>
              {t(' · ที่จุดบริการ ', ' · At gate ')}
              <b>
                {row.busy}
                {t(' คัน', '')}
              </b>
              {' · '}
              {row.lanes.length > 1 ? t('แถวยาวสุด ', 'Longest ') : t('ใช้ระยะ ', 'Length ')}
              <b>
                {display(row.x, 6)}
                {t(' ม.', ' m')}
              </b>
            </span>
            {!empty && (
              <button onClick={() => seek(m.peakTime)} disabled={atPeak}>
                <RotateCcw />
                {t('จุดยาวสุด', 'Jump to peak')}
              </button>
            )}
          </div>
          {time >= seconds(tick(d.duration)) && (
            <small role="status" className="replay-follow-up">
              {t(
                'แสดงสถานะหลังสิ้นช่วงวัดผล ตัวชี้วัดคงค่าของช่วงวัด',
                'Replay is in follow-up. Metrics cover the measurement window.',
              )}
            </small>
          )}
        </section>
        {!empty && sidePanel}
      </div>
      {!empty && !sidePanel && trialPanel && (
        <details className="panel replay-extra replay-trial">
          <summary>
            <ChevronsRight />
            {t('ลองเปลี่ยนอัตราระบายรถ', 'Try a different service rate')}
          </summary>
          <div className="replay-extra-body">{trialPanel}</div>
        </details>
      )}
      <PeakExplanation
        s={s}
        r={r}
        en={en}
        peak={history[locate(history, m.peakTime)]}
        inspect={inspect}
        section={explanation}
      />
      {sidePanel || empty ? (
        <Disclosure
          title={
            <>
              <ChartLine />
              {t('ดูกราฟแถวรถและเวลารอ', 'Queue and wait charts')}
            </>
          }
        >
          {charts}
        </Disclosure>
      ) : (
        charts
      )}
      <Disclosure
        title={
          <>
            <Rows3 />
            {t('ตรวจสอบเหตุการณ์ ตาราง และวิธีคำนวณ', 'Events, data tables and calculations')}
          </>
        }
      >
        <section className="card panel snapshot">
          <div className="spread wrap">
            <h2>
              {t('สถานะ ณ เวลา', 'State at')} {timeLabel(s, shownTime)}
            </h2>
            <div className="row wrap">
              <button onClick={showSnapshot}>
                <Calculator />
                {t('ที่มาของค่า', 'State details')}
              </button>
              {m.spill.first != null && (
                <button onClick={() => seek(m.spill.first!)}>{t('ล้นครั้งแรก', 'First overflow')}</button>
              )}
              {m.peakExcessTime != null && (
                <button onClick={() => seek(m.peakExcessTime!)}>{t('ล้นรุนแรงที่สุด', 'Worst spill')}</button>
              )}
              <button onClick={() => seek(m.peakTime)}>{t('ระยะสูงสุด', 'Peak')}</button>
              <label className="check">
                <input type="checkbox" checked={animate} onChange={(e) => motion(e.target.checked)} />
                {t('เคลื่อนไหว', 'Animate')}
              </label>
            </div>
          </div>
          <Table
            head={[
              t('เข้า', 'In'),
              t('ออก', 'Out'),
              t('รอ', 'Waiting'),
              t('รับบริการ', 'Service'),
              'N',
              'X (m)',
              t('เกิน (ม.)', 'Excess (m)'),
              t('รอนอกพื้นที่', 'Upstream'),
              t('ปฏิเสธ', 'Rejected'),
            ]}
            rows={[
              [
                row.arrivals,
                row.departures,
                row.q,
                row.busy,
                row.n,
                row.x,
                row.excess,
                row.upstream,
                row.rejected,
              ],
            ]}
          />
          <small>
            {t(
              'ภาพสัญลักษณ์ตามบัญชีเหตุการณ์ ไม่จำลองความเร็วรถ · ลากเพื่อเลื่อนหลังขยาย',
              'Symbolic occupancy, no vehicle dynamics. Drag to pan when zoomed.',
            )}
          </small>
        </section>
        <Ledger
          snapshotDetails={snapshotDetails}
          r={r}
          s={s}
          en={en}
          inspect={inspect}
          row={row}
          rerun={rerun}
        />
      </Disclosure>
    </>
  )
}
const Ledger = memo(function Ledger({ r, s, en, inspect, row }: Props & { row: HistoryRow }) {
  const [tab, select] = useState(0),
    m = r.metrics,
    t = translate(en),
    st = r.statistics
  const tabs = [
    t('ผลตลอดช่วง', 'Metrics'),
    t('รถรายคัน', 'Vehicles'),
    t('เหตุการณ์', 'Events'),
    t('ช่วงสถานะ', 'History'),
    t('ช่วงล้น', 'Exceedance'),
    t('รายช่อง', 'Lanes'),
    t('แนววิกฤต', 'Boundaries'),
    t('สถิติ', 'Statistics'),
    t('รายรอบ', 'Replications'),
    t('ทุก 15 นาที', '15 min'),
  ]
  const cols = ['Q', 'N', 'X (m)']
  const at = locate(r.events, row.time)
  const intervals = [m.spill, ...m.boundaries]
  return (
    <section className="card panel ledger">
      <div className="spread wrap">
        <h2>
          {t('ตรวจสอบผล', 'Audit trail')} · {scenarioLabel(s, en)}
        </h2>
        <button className="outline" onClick={() => inspect('meanWait')}>
          <Calculator />
          {t('วิธีคำนวณ', 'Calculation details')}
        </button>
      </div>
      <div className="tabs">
        {tabs.map((n, i) => (
          <button
            key={i}
            className={tab === i ? 'active' : ''}
            aria-pressed={tab === i}
            onClick={() => select(i)}
          >
            {n}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <Table
          head={[t('ตัวชี้วัด', 'Measure'), t('ผล', 'Value'), t('หน่วย', 'Unit')]}
          rows={r.trace.map((x) => [
            <button onClick={() => inspect(x.metricId)}>{en ? x.en : x.th}</button>,
            x.displayValue,
            x.unit,
          ])}
        />
      )}
      {tab === 1 && (
        <Pages
          data={r.vehicles}
          head={[
            'ID',
            t('ประเภท', 'Class'),
            t('ช่อง', 'Lane'),
            t('เข้า (วิ.)', 'Arrival (s)'),
            t('เริ่ม (วิ.)', 'Start (s)'),
            t('ออก (วิ.)', 'Exit (s)'),
            t('รอ (วิ.)', 'Wait (s)'),
            t('รวม (วิ.)', 'Total (s)'),
            t('ยาว (ม.)', 'Body (m)'),
            t('ช่องว่าง (ม.)', 'Gap (m)'),
            t('สถานะ', 'Status'),
          ]}
          row={(v) => [
            v.id,
            v.classId,
            v.lane,
            v.arrival,
            v.start,
            v.departure,
            v.wait,
            v.total,
            v.length,
            v.gap,
            v.status,
          ]}
        />
      )}
      {tab === 2 && (
        <Pages
          data={r.events}
          head={['ID', 't (s)', t('เหตุการณ์', 'Event'), t('รถ', 'Vehicle'), t('ช่อง', 'Lane')]}
          at={at}
          row={(e) => [e.id, e.time, e.kind, e.vehicleId, e.lane]}
        />
      )}
      {tab === 3 && (
        <Pages
          data={r.history}
          at={locate(r.history, row.time)}
          head={[
            '[t',
            'end) s',
            ...cols,
            t('บริการ', 'Service'),
            t('เกิน (ม.)', 'Excess (m)'),
            t('ล้น', 'Overflow'),
            t('รอนอกพื้นที่', 'Upstream'),
            t('เข้า', 'In'),
            t('ออก', 'Out'),
          ]}
          row={(h) => [
            h.time,
            h.end,
            h.q,
            h.n,
            h.x,
            h.busy,
            h.excess,
            h.overflow,
            h.upstream,
            h.arrivals,
            h.departures,
          ]}
        />
      )}
      {tab === 4 && (
        <Pages
          data={r.intervals}
          head={[t('เริ่ม (วิ.)', 'Start (s)'), t('สิ้นสุด (วิ.)', 'End (s)'), t('ระยะเวลา (วิ.)', 'Duration (s)')]}
          row={(v) => [v.start, v.end, v.duration]}
        />
      )}
      {tab === 5 && (
        <Table
          head={[
            t('ช่อง', 'Lane'),
            t('เปิด (วิ.)', 'Open (s)'),
            t('ทำงาน (วิ.)', 'Working (s)'),
            t('สัดส่วนทำงาน', 'Busy fraction'),
            'Q max',
            'X max (m)',
            'S (m)',
            t('เกินสูงสุด (ม.)', 'Max excess (m)'),
            t('เวลาล้น (วิ.)', 'Exceed (s)'),
            t('ครั้ง', 'Episodes'),
            t('ออก', 'Out'),
          ]}
          rows={m.lanes.map((l) => [
            l.lane || (s.des.queue === 'shared' ? t('ร่วม', 'Shared') : t('ยังไม่มีช่อง', 'Unassigned')),
            l.open,
            l.working,
            l.utilization,
            l.peakQ,
            l.peakM,
            l.storage,
            l.peakExcess,
            l.exceed,
            l.episodes,
            l.departures,
          ])}
        />
      )}
      {tab === 6 && (
        <Table
          head={[
            t('แนว', 'Boundary'),
            t('พื้นที่ (ม.)', 'Storage (m)'),
            'X max (m)',
            t('เกิน (ม.)', 'Excess (m)'),
            'X/S',
            t('เวลาล้น (วิ.)', 'Exceed (s)'),
            t('ครั้ง', 'Episodes'),
            t('เฉลี่ย (วิ.)', 'Mean (s)'),
            t('นานสุด (วิ.)', 'Longest (s)'),
          ]}
          rows={intervals.map((v) => [
            v.name,
            v === m.spill && m.lanes.some((l) => l.storage !== m.storage)
              ? t('รายช่อง', 'By lane')
              : v.storage,
            v.peakM,
            v.peakExcess,
            v.maxRatio,
            v.exceed,
            v.episodes,
            v.meanDuration,
            v.longest,
          ])}
        />
      )}
      {tab === 7 && (
        <>
          <p>
            {st.random
              ? t('สัดส่วนรอบที่ล้น', 'Run risk') +
                ' ' +
                st.hits +
                '/' +
                st.runs +
                ' · Wilson 95% ' +
                (st.wilson?.map((x) => display(x)).join(' – ') ?? 'N/A') +
                ' · n* ' +
                (st.suggestedRuns ?? '—')
              : t(
                  'กรณีกำหนดแน่นอน ไม่ใช้ทำนายความน่าจะเป็นภาคสนาม',
                  'Deterministic case. No field probability inferred.',
                )}
          </p>
          <Table
            head={[t('ฐานประชากร', 'Population'), 'P50', 'P85', 'P95', 'P99']}
            rows={(
              [
                ['Q / time', m.timeQ],
                ['N / time', m.timeN],
                ['X (m) / time', m.timeX],
                ['Q / arrivals', m.arrivalQ],
                ['X (m) / arrivals', m.arrivalX],
                ['Wait (s) / vehicles', m.wait],
                ['Max X (m) / runs', st.peak],
              ] as const
            ).map(([key, x]) => [key, x?.p50, x?.p85, x?.p95, x?.p99])}
          />
        </>
      )}
      {tab === 9 && (
        <Pages
          data={m.periods}
          head={[
            t('เริ่ม', 'Start'),
            t('สิ้นสุด', 'End'),
            t('ยกมา', 'Initial'),
            t('เข้า', 'In'),
            t('ออก', 'Out'),
            t('ปฏิเสธ', 'Rejected'),
            t('คงเหลือ', 'Residual'),
            'Q max',
            'X max (m)',
            t('เวลาล้น (วิ.)', 'Exceed (s)'),
          ]}
          row={(p) => [
            timeLabel(s, p.start),
            timeLabel(s, p.end),
            p.initial,
            p.arrivals,
            p.departures,
            p.rejected,
            <button onClick={() => inspect('period.' + m.periods.indexOf(p) + '.residual')}>
              {p.residual}
            </button>,
            p.peakQ,
            p.peakM,
            <button onClick={() => inspect('period.' + m.periods.indexOf(p) + '.exceed')}>{p.exceed}</button>,
          ]}
        />
      )}
      {tab === 8 && (
        <Pages
          data={r.summaries}
          head={[
            t('รอบ', 'Run'),
            'Seed',
            t('สูงสุด (ม.)', 'Peak (m)'),
            t('รอ (วิ.)', 'Wait (s)'),
            t('เวลาล้น (วิ.)', 'Exceed (s)'),
            t('ครั้ง', 'Episodes'),
            t('คงเหลือ', 'Residual'),
            t('หยุดติดตาม', 'Censored'),
          ]}
          row={(v) => [
            v.replication,
            v.seed,
            v.peakM,
            v.meanWait,
            v.exceed,
            v.episodes,
            v.residual,
            v.censored,
          ]}
        />
      )}
    </section>
  )
})
