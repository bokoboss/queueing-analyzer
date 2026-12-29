import { useEffect, useMemo, useRef, useState } from 'react'
import * as ec from 'echarts/core'
import { LineChart, BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, MarkLineComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import type { DesResult } from './des/types'
import type { Scenario } from './domain'
import { Pages, translate } from './ui'
import { display } from './trace'
import { ListOrdered } from 'lucide-react'
ec.use([LineChart, BarChart, GridComponent, TooltipComponent, MarkLineComponent, SVGRenderer])
type Mode = 'x' | 'q' | 'flow' | 'wait' | 'risk'
export function Charts({
  r,
  s,
  time,
  seek,
  en,
  inspect,
  point,
}: {
  point: (kind: 'wait' | 'risk', index: number) => void
  r: DesResult
  s: Scenario
  time: number
  seek: (t: number) => void
  en: boolean
  inspect: (id: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null),
    [mode, choose] = useState<Mode>('x'),
    [scope, range] = useState('first'),
    t = translate(en),
    d = s.des
  const total = Math.round(d.duration * 1000) / 1000,
    cycle = Math.min(total, d.arrival.kind === 'platoon' ? Math.round(d.arrival.cycle * 1000) / 1000 : 120)
  const full = scope === 'all' || time >= cycle
  const horizon = full ? total : cycle
  const modeText = {
    x: t('ระยะครอบครองรวมคันที่รับบริการ', 'Occupied length incl. service'),
    q: t('รถรอ / รถในระบบ', 'Waiting / system'),
    flow: t('เข้า / ออกสะสม', 'Cumulative arrivals / exits'),
    wait: t('การกระจายเวลารอ', 'Wait distribution'),
    risk: t('สัดส่วนรอบที่ระยะสูงสุดเกิน x', 'Fraction of runs with peak above x'),
  }
  const units = { x: t('เมตร', 'm'), q: t('คัน', 'veh'), flow: t('คัน', 'veh'), wait: 's / veh', risk: 'm / %' }
  const timeSeries = ['x', 'q', 'flow'].includes(mode)
  const data = useMemo(() => {
    if (mode === 'wait') return [r.distributions.waits.map((x) => [x.start, x.count])]
    if (mode === 'risk') return [r.distributions.survival.map((x) => [x.x, x.percent])]
    const rows = r.history.filter((h) => h.time >= 0 && h.time < horizon)
    return (
      mode === 'x'
        ? (['x'] as const)
        : mode === 'q'
          ? (['q', 'n'] as const)
          : (['arrivals', 'departures'] as const)
    ).map((key) => {
      const pts = rows.map((h) => [h.time, h[key]])
      pts.push([horizon, pts.at(-1)?.[1] ?? 0])
      return pts
    })
  }, [mode, r, horizon])
  useEffect(() => {
    const el = ref.current!,
      chart = ec.init(el, undefined, { renderer: 'svg' })
    const axis = {
      axisLabel: { color: '#526961', fontFamily: 'DM Sans Variable', fontSize: 12 },
      axisLine: { show: false },
      axisTick: { show: false },
    }
    const showLimit = mode === 'x' && !d.laneSpecs.some((l) => l.storage != null)
    const markLine = showLimit
      ? {
          silent: true,
          symbol: 'none',
          lineStyle: { color: '#ac482c', type: 'dashed' },
          label: {
            position: 'insideEndTop',
            color: '#a43c1e',
            formatter: (en ? 'Storage ' : 'แนวจำกัดพื้นที่ ') + display(r.metrics.storage) + ' m',
            fontFamily: 'Noto Sans Thai Variable',
          },
          data: [{ yAxis: r.metrics.storage }],
        }
      : undefined
    const series = data.map((points, i) => ({
      name:
        mode === 'flow'
          ? i
            ? 'D'
            : 'A'
          : mode === 'q'
            ? i
              ? 'N'
              : 'Q'
            : mode === 'wait'
              ? 'veh'
              : mode === 'risk'
                ? '%'
                : 'm',
      type: mode === 'wait' ? 'bar' : 'line',
      step: 'end',
      data: points,
      showSymbol: false,
      lineStyle: { width: 2.8 },
      areaStyle: mode === 'x' ? { opacity: 0.085 } : undefined,
      markLine,
    }))
    if (showLimit && mode === 'x') {
      const over: number[][] = []
      for (let k = 0; k < data[0].length - 1; k++) {
        const [a, x] = data[0][k],
          [b, y] = data[0][k + 1],
          limit = r.metrics.storage
        if (x > limit || y > limit)
          over.push([a, Math.max(x, limit)], [b, Math.max(x, limit)], [b, Math.max(y, limit)], [b, NaN])
      }
      series.push({ ...series[0], name: 'Excess', data: over, areaStyle: undefined, markLine: undefined })
    }
    chart.setOption({
      animation: false,
      color: ['#166550', mode === 'x' ? '#ae482a' : '#a07231'],
      grid: { left: 40, right: 25, top: 17, bottom: 35 },
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true },
      xAxis: {
        ...axis,
        type: 'value',
        min: 0,
        max: timeSeries ? horizon : undefined,
        interval: timeSeries && horizon === 120 ? (el.clientWidth < 500 ? 30 : 15) : undefined,
        splitNumber: el.clientWidth < 500 ? 4 : 8,
        splitLine: { show: false },
        axisLabel: { ...axis.axisLabel, hideOverlap: true },
      },
      yAxis: {
        ...axis,
        min: 0,
        type: 'value',
        splitNumber: 4,
        splitLine: { lineStyle: { color: '#dedfd5' } },
      },
      series,
    })
    const resize = new ResizeObserver(() => chart.resize())
    resize.observe(el)
    return () => {
      resize.disconnect()
      chart.dispose()
    }
  }, [data, r, mode, d, en, horizon, timeSeries])
  const metric = { x: 'peakM', q: 'peakQ', flow: 'arrivals', wait: 'meanWait', risk: 'risk' }[mode]
  return (
    <section className="panel chart-panel">
      <div className="spread chart-title">
        <div className="row wrap">
          <select
            aria-label={t('เลือกกราฟ', 'Chart')}
            value={mode}
            onChange={(e) => choose(e.target.value as Mode)}
          >
            {Object.entries(modeText).map(([k, n]) => (
              <option value={k} key={k}>
                {n}
              </option>
            ))}
          </select>
          <small>{units[mode]}</small>
          <button
            aria-label={t('วิธีคำนวณกราฟ', 'Chart details')}
            onClick={() => inspect(timeSeries ? 'snapshot' : metric)}
          >
            <ListOrdered />
          </button>
        </div>
        {timeSeries && (
          <select
            aria-label={t('ช่วงกราฟ', 'Chart range')}
            value={full ? 'all' : 'first'}
            onChange={(e) => {
              range(e.target.value)
              if (e.target.value === 'first' && time >= cycle) seek(0)
            }}
          >
            <option value="first">{en ? 'First ' + cycle + ' s' : cycle + ' วินาทีแรก'}</option>
            <option value="all">{t('ตลอดช่วง', 'Full period')} · s</option>
          </select>
        )}
      </div>
      <div
        className="plot"
        ref={ref}
        role="img"
        aria-label={modeText[mode]}
        onClick={(e) => {
          if (mode === 'wait' || mode === 'risk') {
            const chart = ec.getInstanceByDom(e.currentTarget)
            if (!chart || !data[0].length) return
            const rect = e.currentTarget.getBoundingClientRect()
            const pos = [e.clientX - rect.left, e.clientY - rect.top]
            if (!chart.containPixel({ gridIndex: 0 }, pos)) return
            const x = chart.convertFromPixel({ gridIndex: 0 }, pos)[0]
            let index = 0
            for (let i = 1; i < data[0].length; i++) {
              if (
                mode === 'risk'
                  ? data[0][i][0] <= x
                  : Math.abs(data[0][i][0] - x) < Math.abs(data[0][index][0] - x)
              )
                index = i
            }
            point(mode, index)
          } else if (timeSeries) {
            const chart = ec.getInstanceByDom(e.currentTarget)
            const box = e.currentTarget.getBoundingClientRect()
            const pos = [e.clientX - box.left, e.clientY - box.top]
            if (!chart || !chart.containPixel({ gridIndex: 0 }, pos)) return
            const seconds = chart.convertFromPixel({ gridIndex: 0 }, pos)[0]
            seek(Math.max(0, Math.min(Math.round(horizon * 1000) - 1, Math.round(seconds * 1000))) / 1000)
          }
        }}
      />
      {timeSeries && time < horizon && time >= 0 && (
        <div className="cursor-track">
          <i style={{ left: (time / horizon) * 100 + '%' }} />
        </div>
      )}
      {!timeSeries && (
        <small>
          {mode === 'wait'
            ? t('แกนนอน วินาทีเต็ม [x, x+1) · แกนตั้ง จำนวนคัน', 'x in seconds [x, x+1) · y in vehicles')
            : t('แกนนอน ระยะ (ม.) · แกนตั้ง สัดส่วนรอบ (%)', 'x in metres · y in percent of runs')}
        </small>
      )}
      {(mode === 'wait' || mode === 'risk') && (
        <details>
          <summary>{t('ตารางข้อมูลกราฟและวิธีคำนวณ', 'Chart values and calculations')}</summary>
          {mode === 'wait' ? (
            <Pages
              key="wait"
              data={r.distributions.waits}
              head={['[a (s)', 'b) (s)', t('จำนวนคัน', 'Vehicles')]}
              row={(v) => [
                v.start,
                v.end,
                <button onClick={() => point('wait', r.distributions.waits.indexOf(v))}>{v.count}</button>,
              ]}
            />
          ) : (
            <Pages
              key="risk"
              data={r.distributions.survival}
              head={['x (m)', t('รอบที่เกิน', 'Runs above'), '%']}
              row={(v) => [
                v.x,
                v.above,
                <button onClick={() => point('risk', r.distributions.survival.indexOf(v))}>
                  {display(v.percent)}
                </button>,
              ]}
            />
          )}
        </details>
      )}
    </section>
  )
}
