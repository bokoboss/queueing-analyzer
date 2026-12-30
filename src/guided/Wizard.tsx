import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { ArrowLeft, ArrowRight, ChartNoAxesColumn, Settings2, X } from 'lucide-react'
import { translate } from '../ui'
import { demand, patternNeeded, problemAt, readTime, clock, type Draft } from './model'
import { Site, Cars, Rhythm, Gate, Review, Steps, labels, ErrorText } from './Steps'
import { syncSteps, useStepHistory } from './history'
import './wizard.css'

export type WizardProgress = {
  draft: Draft
  page: number
  highest: number
  editing: boolean
  initialGate?: string
}
export type WizardStatus = WizardProgress & { changed: boolean }
interface Props {
  ref?: Ref<WizardStatus>
  resume?: WizardProgress
  initial: Draft
  en: boolean
  review?: boolean
  submit: (d: Draft) => void
  cancel: () => void
  dismissDialog?: () => void
  busy: boolean
  error?: string
  switchToAdvanced?: () => void
}

// Each project owns its saved inputs. No change escapes this form until the user confirms the review.
export function Wizard({
  ref,
  resume,
  initial,
  en,
  review = false,
  submit,
  cancel,
  dismissDialog,
  busy,
  error,
  switchToAdvanced,
}: Props) {
  const t = translate(en)
  // A language switch changes the default gate label. It is not an edit to a restored draft.
  const [baseline] = useState(() => ({ ...initial, gate: resume?.initialGate ?? initial.gate }))
  const [d, change] = useState(resume?.draft ?? initial)
  const [page, setPage] = useState(
    () =>
      resume?.page ??
      (review ? ([0, 1, 2, 3].find((step) => Object.keys(problemAt(initial, step)).length) ?? 4) : 0),
  )
  const [highest, setHighest] = useState(resume?.highest ?? page)
  const [showIssues, show] = useState(false)
  const [editing, edit] = useState(resume?.editing ?? false)
  useImperativeHandle(
    ref,
    () => ({
      draft: d,
      initialGate: baseline.gate,
      page,
      highest,
      editing,
      changed: (Object.keys(d) as (keyof Draft)[]).some((key) =>
        key === 'sampleRows'
          ? d.sampleRows.table !== baseline.sampleRows.table ||
            d.sampleRows.times !== baseline.sampleRows.times
          : d[key] !== baseline[key],
      ),
    }),
    [d, page, highest, editing, baseline],
  )
  const form = useRef<HTMLFormElement>(null)
  const parsed = useMemo(() => demand(d, en), [d, en])
  const v = 'count' in parsed ? parsed : undefined
  const available = v && !patternNeeded(v) ? [0, 1, 3, 4] : [0, 1, 2, 3, 4]
  const index = available.indexOf(page)
  const last = page === 4
  const errors = showIssues ? problemAt(d, page, en) : {}
  const update = (patch: Partial<Draft>) => change((prev) => ({ ...prev, ...patch }))
  const next = last ? 5 : editing ? 4 : available[index + 1]
  const action = last
    ? t('ดูผลจำลอง', 'Run simulation')
    : next === 4
      ? t('ตรวจข้อมูล', 'Review')
      : t('ถัดไป', 'Next')
  const leave = t('ยกเลิก', 'Cancel')
  useStepHistory(index, (i) => move(available[Math.min(i, available.length - 1)]), cancel, dismissDialog)
  function move(target: number, fromReview = false) {
    if (busy || target === page) return
    if (target > page) {
      // A changed time window or input type can invalidate previously completed steps.
      for (const step of available) {
        if (step >= target) break
        if (Object.keys(problemAt(d, step, en)).length) {
          syncSteps(available.indexOf(step) + 1)
          setPage(step)
          setHighest((h) => Math.max(h, step))
          show(true)
          requestAnimationFrame(() =>
            form.current
              ?.querySelector<HTMLElement>('[aria-invalid="true"], fieldset[aria-describedby] input')
              ?.focus(),
          )
          return
        }
      }
    }
    if (target === 5) {
      submit({
        ...d,
        gate: d.gate.trim(),
        start: clock(readTime(d.start), false),
        end: clock(readTime(d.end), false),
      })
      return
    }
    show(false)
    edit(fromReview)
    setPage(target)
    setHighest((h) => Math.max(h, target))
  }
  useEffect(() => {
    if (!showIssues) {
      form.current?.querySelector('h1')?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [page, showIssues])
  const common = { d, update, errors, en }
  return (
    <section className="guided-entry" aria-label={t('กรอกข้อมูลทีละขั้น', 'Guided data entry')}>
      <Steps
        d={d}
        v={v}
        available={available}
        step={page}
        highest={highest}
        en={en}
        busy={busy}
        edit={(step) => move(step, last)}
      />
      <form
        noValidate
        ref={form}
        className="panel entry"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault()
          move(next)
        }}
      >
        <div className="entry-body" key={page}>
          <div className="line progress">
            <span className="eyebrow">
              {t(
                'ขั้นที่ ' + (index + 1) + ' จาก ' + available.length,
                'Step ' + (index + 1) + ' of ' + available.length,
              )}{' '}
              <span className="mobile-label">· {labels(en)[page]}</span>
            </span>
            <span className="track" aria-hidden="true">
              {available.map((s) => (
                <i key={s} className={page >= s ? 'filled' : ''} />
              ))}
            </span>
            {page > 0 && (
              <button
                type="button"
                className="leave"
                aria-label={leave}
                title={leave}
                onClick={cancel}
                disabled={busy}
              >
                <X />
              </button>
            )}
          </div>
          {page === 0 && <Site {...common} />}
          {page === 1 && <Cars {...common} v={v} failure={'reason' in parsed ? parsed.reason : undefined} />}
          {page === 2 && v && <Rhythm {...common} v={v} />}
          {page === 3 && <Gate {...common} />}
          {last && v && <Review d={d} en={en} v={v} edit={(step) => move(step, true)} />}
          {last && <ErrorText>{error}</ErrorText>}
        </div>
        <div className="entry-actions">
          {page > 0 ? (
            <button className="link" type="button" disabled={busy} onClick={() => move(available[index - 1])}>
              <ArrowLeft />
              {t('ย้อนกลับ', 'Back')}
            </button>
          ) : (
            <button type="button" className="link" onClick={cancel} disabled={busy}>
              {leave}
            </button>
          )}
          <button data-testid="guided-next" type="submit" className="primary" disabled={busy}>
            {last && <ChartNoAxesColumn />}
            {busy ? t('กำลังจำลอง…', 'Running…') : action}
            {!last && <ArrowRight />}
          </button>
        </div>
      </form>
      {page === 0 && switchToAdvanced && (
        <button type="button" disabled={busy} onClick={switchToAdvanced} className="manual">
          <Settings2 />
          {t('ตั้งค่าโครงการเอง', 'Manual project setup')}
        </button>
      )}
    </section>
  )
}
