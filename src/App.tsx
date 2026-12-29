import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Play,
  Plus,
  Save,
  Settings2,
  Square,
} from 'lucide-react'
import {
  noCriterion,
  engineVersion,
  examples,
  projectSchema,
  scenarioSchema,
  snapshot,
  timeLabel,
  type Project,
  type Scenario,
  type Run,
  type ComparisonRow,
  type Criterion,
} from './domain'
import { restore, persist, getPreference, setPreference } from './store'
import { translate, Warning } from './ui'
import { Projects } from './Projects'
import { Brand, DemoNotice, Welcome } from './Welcome'
import { scenarioLabel, usesGateTemplate } from './scenarioLabel'
import { Advanced, Inputs, DemandImport, Metadata, validation } from './Inputs'
import { Replay } from './Replay'
import type { TraceStep } from './trace'
import { Quick } from './analytical/Quick'
import { Compare } from './Compare'
import { Details, Exports, ReportView } from './ReportView'
import type { Format, ReportContext } from './report'
import type { Job } from './worker'
import type { Grid } from './design'

type View = 'des' | 'quick' | 'compare' | 'report'
type Modal = 'projects' | 'advanced' | 'import' | 'meta' | 'details' | 'export' | ''
export function App() {
  const [en, language] = useState(() => getPreference('qa2.lang') === 'en'),
    t = translate(en)
  // undefined while restoring, null when the user has not chosen a project.
  const [p, setProject] = useState<Project | null>(),
    [view, tab] = useState<View>('des'),
    [modal, popup] = useState<Modal>(''),
    [initial, setInitial] = useState('')
  const [busy, progress] = useState(''),
    [error, fail] = useState(''),
    [notice, note] = useState(''),
    [saveError, saveFail] = useState(false)
  const [run, result] = useState<Run>(),
    [rows, compare] = useState<ComparisonRow[]>([])
  const [metric, choose] = useState(''),
    [comparison, focusRow] = useState<ComparisonRow>(),
    [mobile, toggle] = useState(false)
  const [format, fmt] = useState<Format>('pdf'),
    [report, configure] = useState<Partial<ReportContext>>({ summary: true })
  const current = useRef<Worker | null>(null)
  const s = p?.scenarios.find((x) => x.id === p.activeId)
  function cancel() {
    const old = current.current
    current.current = null
    old?.terminate()
    progress('')
  }
  function start(job: Job) {
    cancel()
    fail('')
    note('')
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    current.current = w
    progress('…')
    w.onmessage = ({ data }) => {
      if (w !== current.current) return
      if (data.progress) {
        progress(data.progress.join(' / '))
        return
      }
      cancel()
      if (data.error) fail(data.error)
      else if (data.run) result(data.run)
      else if (data.rows) compare(data.rows)
    }
    w.onerror = (e) => {
      if (w === current.current) {
        cancel()
        fail(e.message || 'Worker error')
      }
    }
    w.postMessage(job)
  }
  function compute(a: Scenario, replication = 1) {
    const check = scenarioSchema.safeParse(a)
    if (!check.success) {
      fail(validation(a, en))
      return
    }
    result(undefined)
    configure({ summary: true })
    toggle(false)
    start({ type: 'run', scenario: a, replication })
  }
  function clear() {
    cancel()
    result(undefined)
    compare([])
    fail('')
    note('')
    configure({ summary: true })
    focusRow(undefined)
  }
  function close() {
    popup('')
    setInitial('')
  }
  function open(q: Project, auto = false) {
    clear()
    close()
    setProject(q)
    toggle(false)
    const active = q.scenarios.find((x) => x.id === q.activeId)
    tab(active?.mode ?? 'des')
    if (active && auto) compute(active)
  }
  useEffect(() => {
    let live = true
    restore()
      .then((q) => {
        if (!live) return
        if (q)
          open(
            q,
            q.scenarios.every((x) => x.sourceType === 'synthetic'),
          )
        else setProject(null)
      })
      .catch(() => {
        if (live) {
          saveFail(true)
          setProject(null)
        }
      })
    return () => {
      live = false
      current.current?.terminate()
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'th'
    setPreference('qa2.lang', en ? 'en' : 'th')
  }, [en])
  useEffect(() => {
    if (!p || !projectSchema.safeParse(p).success) return
    persist(p)
      .then(() => saveFail(false))
      .catch(() => saveFail(true))
  }, [p])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => note(''), 4000)
    return () => clearTimeout(id)
  }, [notice])
  if (p === undefined)
    return (
      <main>
        <p>{t('กำลังเปิดโครงการ', 'Loading project')}…</p>
      </main>
    )
  function projects(action = '') {
    setInitial(action)
    popup('projects')
  }
  const loadExample = () => open(examples(en), true)
  const languageButton = (
    <button
      data-testid="language"
      aria-label={en ? 'EN · Language' : 'TH · ภาษา'}
      onClick={() => language(!en)}
    >
      {en ? 'EN' : 'TH'}
      <ChevronDown size={13} />
    </button>
  )
  const storageWarning = saveError && (
    <Warning>
      {t('ไม่สามารถบันทึกในเบราว์เซอร์ โปรดสำรอง JSON', 'Browser storage unavailable. Back up JSON.')}
    </Warning>
  )
  const projectDialog = modal === 'projects' && (
    <Projects p={p} en={en} close={close} open={open} initial={initial} />
  )
  const footer = (
    <footer>
      {p && (
        <span>
          Queueing Analyzer {engineVersion}　·　{t('รอตรวจสอบภาคสนาม', 'Field validation pending')}
        </span>
      )}
      <span className="credit" lang="en">
        Orchestrated by <strong>KITTIPAT TANGITTINUNT</strong>
      </span>
      {run && <span>{run.runId}</span>}
    </footer>
  )
  if (!p)
    return (
      <>
        <header className="top welcome-top">
          <div className="brand">
            <Brand />
          </div>
          <div className="row tools">{languageButton}</div>
        </header>
        <main className="welcome-main">
          {storageWarning}
          <Welcome en={en} create={() => projects('new')} load={() => projects()} demo={loadExample} />
          {footer}
        </main>
        {projectDialog}
      </>
    )
  const project = p
  const valid = projectSchema.safeParse(project).success,
    issue = s ? validation(s, en) : ''
  function update(a: Scenario, b = project) {
    clear()
    setProject(snapshot(b, a))
  }
  function add(a: Scenario) {
    const next = {
      ...structuredClone(a),
      id: crypto.randomUUID(),
      parentId: s!.id,
      name: a.id === s?.id ? a.name + ' (' + (project.scenarios.length + 1) + ')' : a.name,
    }
    open(
      {
        ...project,
        revision: project.revision + 1,
        scenarios: [...project.scenarios, next],
        activeId: next.id,
      },
      true,
    )
  }
  function inspect(id: string, row?: ComparisonRow) {
    choose(id)
    focusRow(row)
    popup('details')
  }
  function snapshotDetails(step: TraceStep) {
    if (!run?.des || step.runId !== run.runId) return
    result({ ...run, trace: [...run.trace.filter((x) => x.stepId !== step.stepId), step] })
    inspect(step.stepId)
  }
  function evaluate(c: Criterion, grid?: Grid) {
    if (!s) return
    const next = { ...s, criterion: c }
    const q = snapshot(project, next)
    if (JSON.stringify(s.criterion) !== JSON.stringify(c)) update(next)
    compare([])
    start({
      type: 'compare',
      scenarios: [
        next,
        ...q.scenarios.filter(
          (a) => a.id !== s.id && a.mode === s.mode && (s.mode === 'des' || s.quick.unit === a.quick.unit),
        ),
      ],
      criterion: c,
      grid,
    })
  }
  function navigate(v: View) {
    if (!s || !valid || busy) return
    if (v === 'des' || v === 'quick') {
      if (s.mode !== v) {
        const a: Scenario = {
          ...s,
          mode: v,
          criterion: s.inactiveCriterion ?? { ...noCriterion },
          inactiveCriterion: s.criterion,
        }
        update(a)
        compute(a)
      } else if (!run) compute(s)
    } else if (v === 'compare' && !rows.length) evaluate(s.criterion)
    else if (v === 'report' && !run) compute(s)
    tab(v)
    toggle(false)
  }
  const nav = {
    des: [<Activity />, t('จำลองแถวคอย', 'Simulation')],
    compare: [<Columns2 />, t('เปรียบเทียบ', 'Compare')],
    report: [<FileText />, t('รายงาน', 'Reports')],
    quick: [<BookOpen />, t('ทฤษฎี', 'Theory')],
  } as const
  const title = {
    des: t('แถวคอยหน้าไม้กั้น', 'Gate queue'),
    compare: t('เปรียบเทียบทางเลือก', 'Compare alternatives'),
    report: t('ตัวอย่างก่อนพิมพ์', 'Report preview'),
    quick: t('วิเคราะห์ด้วยสมการ', 'Quick analysis'),
  }
  const period = s ? timeLabel(s, s.des.duration, true) : ''
  const context: ReportContext | undefined =
    run && s && run.scenarioId === s.id ? { ...report, run, project, comparison: rows, en } : undefined
  const save = () =>
    persist(project)
      .then(() => note(t('บันทึกในเครื่องแล้ว', 'Saved locally')))
      .catch(() => saveFail(true))
  const detailsCtx =
    context ??
    (comparison
      ? {
          project,
          comparison: rows,
          run: {
            scenarioId: comparison.scenario.id,
            runId: comparison.runId,
            trace: comparison.trace,
            inputHash: comparison.inputHash ?? '',
            created: comparison.created ?? '',
            engineVersion,
          },
          en,
        }
      : undefined)
  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => projects()}>
          <Brand />
        </button>
        <nav>
          {(Object.keys(nav) as View[]).map((v) => (
            <button
              key={v}
              data-testid={'nav-' + v}
              disabled={!s || !valid || !!busy}
              aria-current={view === v ? 'page' : undefined}
              onClick={() => navigate(v)}
            >
              {nav[v][0]}
              {nav[v][1]}
            </button>
          ))}
        </nav>
        <div className="row tools">
          <button
            title={t('โครงการ', 'Projects')}
            aria-label={t('โครงการ', 'Projects')}
            data-testid="projects"
            onClick={() => projects()}
          >
            <FolderOpen />
          </button>
          <button
            title={t('บันทึก', 'Save')}
            aria-label={t('บันทึก', 'Save')}
            data-testid="save"
            disabled={!valid}
            onClick={save}
          >
            <Save />
          </button>
          {languageButton}
        </div>
      </header>
      <main>
        {notice && (
          <div role="status" className="toast">
            {notice}
          </div>
        )}
        {storageWarning}
        {!s ? (
          <section className="blank panel">
            <h1>{p.name}</h1>
            <p>
              {t(
                'เริ่มจากทางเลือกแรก ระบุประตู ช่วงเวลา ปริมาณรถ และที่มาของข้อมูล',
                'Create a scenario and specify the gate, period, demand and sources.',
              )}
            </p>
            <div className="row wrap">
              <button className="primary" onClick={() => projects('create')}>
                <Plus />
                {t('สร้างทางเลือก', 'New scenario')}
              </button>
              <button className="outline" onClick={loadExample}>
                {t('เปิดตัวอย่างหน้าไม้กั้น', 'Open gate example')}
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="hero spread">
              <div className="context">
                <div className="crumb row">
                  <button onClick={() => popup('meta')}>{p.name}</button>
                  <span>/</span>
                  <button onClick={() => popup('meta')}>
                    {t('ประตู', 'Gate')} {s.gateId}
                  </button>
                  <span>/</span>
                  {s.direction === 'in' ? t('ขาเข้า', 'Entry') : t('ขาออก', 'Exit')}
                  <span>·</span>
                  {s.mode === 'quick'
                    ? s.quick.model
                    : {
                        synthetic: t('ข้อมูลสมมติ', 'Synthetic'),
                        user: t('ผู้ใช้ระบุ', 'User input'),
                        survey: t('ข้อมูลสำรวจ', 'Survey'),
                        assumption: t('ข้อสมมติ', 'Assumption'),
                        legacy: t('ข้อมูลเดิม', 'Legacy'),
                        default: t('ค่าเริ่มต้น', 'Default'),
                      }[s.sourceType]}
                </div>
                <h1>{title[view]}</h1>
              </div>
              <div className="row toolbar">
                <div className="row tight">
                  <select
                    data-testid="scenario"
                    className={usesGateTemplate(s) ? 'example-select' : undefined}
                    aria-label={t('ทางเลือก', 'Scenario')}
                    value={s.id}
                    disabled={!valid || !!busy}
                    onChange={(e) => {
                      const next = project.scenarios.find((x) => x.id === e.target.value)!
                      const mode = view
                      open({ ...project, activeId: e.target.value }, true)
                      if (mode === 'report') tab('report')
                      if (mode === 'compare') {
                        tab(mode)
                        start({
                          type: 'compare',
                          scenarios: [
                            next,
                            ...project.scenarios.filter(
                              (a) =>
                                a.id !== next.id &&
                                a.mode === next.mode &&
                                (a.mode === 'des' || next.quick.unit === a.quick.unit),
                            ),
                          ],
                          criterion: next.criterion,
                        })
                      }
                    }}
                  >
                    {p.scenarios.map((x) => (
                      <option key={x.id} value={x.id}>
                        {scenarioLabel(x, en)}
                      </option>
                    ))}
                  </select>
                  <button
                    title={t('ทำสำเนาทางเลือก', 'Duplicate scenario')}
                    aria-label={t('ทำสำเนาทางเลือก', 'Duplicate scenario')}
                    disabled={!valid || !!busy}
                    onClick={() => projects('duplicate')}
                  >
                    <Copy />
                  </button>
                </div>
                <button
                  className="outline period"
                  title={t('ช่วงเวลาและข้อมูลโครงการ', 'Period and project information')}
                  onClick={() => popup('meta')}
                >
                  <CalendarDays />
                  {s.day === 'weekday'
                    ? t('วันธรรมดา', 'Weekday')
                    : s.day === 'weekend'
                      ? t('วันหยุด', 'Weekend')
                      : t('วันพิเศษ', 'Special')}
                  {' · '}
                  {s.start} – {period.startsWith(s.date) ? period.slice(11) : period}
                  <ChevronDown />
                </button>
                {busy ? (
                  <button
                    className="primary"
                    data-testid="cancel"
                    onClick={() => {
                      cancel()
                      note(t('ยกเลิกแล้ว', 'Cancelled'))
                    }}
                  >
                    <Square />
                    {t('ยกเลิก', 'Cancel')} {busy}
                  </button>
                ) : view === 'report' && context ? (
                  <button
                    className="primary"
                    data-testid="open-export"
                    disabled={!valid || report.sections?.length === 0}
                    onClick={() => popup('export')}
                  >
                    <Download />
                    {t('ส่งออกรายงาน', 'Export report')}
                  </button>
                ) : view === 'compare' ? (
                  <button className="primary" disabled={!valid} onClick={() => add(s)}>
                    <Plus />
                    {t('เพิ่มทางเลือก', 'Add alternative')}
                  </button>
                ) : (
                  <button className="primary" data-testid="run" disabled={!valid} onClick={() => compute(s)}>
                    <Play />
                    {view === 'quick' ? t('คำนวณ', 'Calculate') : t('เริ่มจำลอง', 'Run simulation')}
                  </button>
                )}
                {view === 'des' && (
                  <button
                    className="mobile-toggle outline"
                    aria-expanded={mobile}
                    aria-label={t('ตั้งค่าการจำลอง', 'Simulation settings')}
                    onClick={() => toggle(!mobile)}
                  >
                    <Settings2 />
                    {t('ตั้งค่าการจำลอง', 'Settings')}
                    <ChevronDown />
                  </button>
                )}
              </div>
            </section>
            {s.sourceType === 'synthetic' && <DemoNotice s={s} en={en} create={() => projects('new')} />}
            {(issue || error || !valid) && (
              <Warning>
                {issue ||
                  error ||
                  t('ข้อมูลไม่ครบ กรุณาตรวจชื่อโครงการและทางเลือก', 'Check project name and scenario inputs.')}
              </Warning>
            )}
            <div className={'workspace page-' + view + (mobile ? ' editing' : '')} key={s.id}>
              {view === 'des' && (
                <>
                  <Inputs
                    s={s}
                    change={update}
                    en={en}
                    advanced={() => popup('advanced')}
                    load={() => popup('import')}
                  />
                  <div className="stack work-stack">
                    {run?.des ? (
                      <Replay
                        key={run.runId}
                        s={s}
                        r={run.des}
                        en={en}
                        rerun={(i) => compute(s, i)}
                        inspect={inspect}
                        snapshotDetails={snapshotDetails}
                      />
                    ) : (
                      <section className="panel blank">
                        <h2>
                          {busy
                            ? t('กำลังจำลอง', 'Simulating')
                            : t('รอคำนวณจากข้อมูลปัจจุบัน', 'Results out of date')}
                        </h2>
                        <p>
                          {busy
                            ? busy
                            : t(
                                'ตรวจค่าและหน่วย แล้วกดเริ่มจำลอง ระบบซ่อนผลเก่าจนกว่าจะคำนวณใหม่',
                                'Review inputs and run the simulation. Previous results are hidden until recalculation.',
                              )}
                        </p>
                        {!busy && (
                          <button className="outline" onClick={() => popup('meta')}>
                            {t('ข้อมูลโครงการและที่มา', 'Project and sources')}
                          </button>
                        )}
                      </section>
                    )}
                  </div>
                </>
              )}
              {view === 'quick' && (
                <Quick
                  en={en}
                  input={s.quick}
                  onChange={(quick) => update({ ...s, quick })}
                  run={() => compute(s)}
                  result={run?.quick}
                  inspect={inspect}
                />
              )}
              {view === 'compare' && (
                <Compare
                  s={s}
                  excluded={
                    project.scenarios.filter(
                      (a) => a.mode !== s.mode || (s.mode === 'quick' && s.quick.unit !== a.quick.unit),
                    ).length
                  }
                  en={en}
                  rows={rows}
                  evaluate={evaluate}
                  busy={!!busy}
                  add={add}
                  inspect={(row) => inspect('delta', row)}
                  edit={() => navigate(s.mode)}
                />
              )}
              {view === 'report' &&
                (context ? (
                  <ReportView
                    ctx={context}
                    config={format}
                    apply={(change, f) => {
                      configure({ ...report, ...change })
                      if (f) fmt(f)
                    }}
                    inspect={inspect}
                    exporting={() => popup('export')}
                  />
                ) : (
                  <section className="card panel">
                    <p>
                      {busy ? t('กำลังจัดทำรายงาน', 'Preparing report') : t('ไม่มีผลปัจจุบัน', 'No current result')}
                    </p>
                  </section>
                ))}
            </div>
          </>
        )}
        {footer}
      </main>
      {projectDialog}
      {s && modal === 'advanced' && <Advanced s={s} en={en} change={update} close={close} />}
      {s && modal === 'import' && <DemandImport s={s} en={en} change={update} close={close} />}
      {s && modal === 'meta' && (
        <Metadata
          p={p}
          s={s}
          en={en}
          close={close}
          apply={(q, a) => {
            update(a, q)
            close()
            tab(a.mode)
          }}
        />
      )}
      {modal === 'details' && detailsCtx && (
        <Details
          ctx={detailsCtx}
          metric={metric}
          row={comparison}
          close={close}
          open={(id) => {
            configure({ metric: id, summary: false })
            tab('report')
            close()
          }}
        />
      )}
      {modal === 'export' && context && <Exports ctx={context} format={format} close={close} />}
    </>
  )
}
