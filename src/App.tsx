import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays,
  ChevronDown,
  Copy,
  Download,
  Play,
  Plus,
  Settings2,
  Square,
  Pencil,
  ListChecks,
  SlidersHorizontal,
} from 'lucide-react'
import {
  forMethod,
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
import { getPreference, setPreference } from './store'
import { useTabReload, type TabState } from './reload'
import { translate, Warning } from './ui'
import { ProjectConflict, Projects, UndoNotice } from './Projects'
import { useProjectSession, type Origin } from './useProjectSession'
import { DemoNotice, Welcome } from './Welcome'
import { Brand, WorkspaceHeader } from './Header'
import { scenarioLabel, usesGateTemplate } from './scenarioLabel'
import { Advanced, Inputs, validation } from './Inputs'
import { Metadata } from './Metadata'
import { DemandImport } from './DemandImport'
import { Replay } from './Replay'
import type { TraceStep } from './trace'
import { Quick } from './analytical/Quick'
import { Compare } from './Compare'
import { Details, Exports, ReportOptionsButton, ReportView } from './ReportView'
import type { Format, ReportContext } from './report'
import type { Job } from './worker'
import { startJob } from './workerClient'
import type { Grid } from './design'
import type { WizardProgress, WizardStatus } from './guided/Wizard'
import { GuidedEntry, type Entry, type Exit } from './guided/Entry'
import { guidedDraft, arrivalDescription, gateLabel } from './guidedScenario'
import { TrialActions, useExperiments } from './Experiments'
import { isFull, previewProject, refreshTrial } from './guided/alternatives'

type View = TabState['view']
type Modal = 'projects' | 'advanced' | 'sampling' | 'import' | 'meta' | 'details' | 'export' | ''
type Method = Scenario['mode']
function compatible(a: Scenario, base: Scenario) {
  return base.mode === 'des' || base.quick.unit === a.quick.unit
}
function comparisonJob(project: Project, base: Scenario, grid?: Grid): Job {
  return {
    type: 'compare',
    scenarios: [
      base,
      ...project.scenarios
        .filter((a) => a.id !== base.id && compatible(a, base))
        .map((a) => forMethod(a, base.mode)),
    ],
    criterion: base.criterion,
    grid,
  }
}
export function App() {
  const [en, language] = useState(() => getPreference('qa2.lang') === 'en'),
    t = translate(en)
  const [view, tab] = useState<View>('des'),
    [method, setMethod] = useState<Method>('des'),
    [comparisonMethod, setComparisonMethod] = useState<Method>('des'),
    [modal, popup] = useState<Modal>(''),
    [initial, setInitial] = useState('')
  const [busy, progress] = useState(''),
    [error, fail] = useState(''),
    [notice, note] = useState('')
  const [run, result] = useState<Run>(),
    [rows, compare] = useState<ComparisonRow[]>([])
  const [metric, choose] = useState(''),
    [comparison, focusRow] = useState<ComparisonRow>(),
    [mobile, toggle] = useState(false)
  const [format, fmt] = useState<Format>('pdf'),
    [report, configure] = useState<Partial<ReportContext>>({ summary: true })
  const current = useRef<(() => void) | null>(null)
  const [retryJob, setRetryJob] = useState<Job>()
  const failure = useRef<HTMLDivElement>(null)
  const session = useProjectSession(en, note, resume, close, leaveProject)
  const { p, latest, stored, lastValid, example, conflict, setConflict, deleted } = session
  const s = useMemo(() => stored && forMethod(stored, method), [stored, method])
  const [entry, enter] = useState<Entry>()
  const wizard = useRef<WizardStatus>(null)
  const [resumedForm, setResumedForm] = useState<WizardProgress>()
  // A draft never becomes part of the example project.
  const [held, hold] = useState<WizardProgress>()
  const [manual, setManual] = useState(false)
  const draft = useMemo(() => (s?.guide ? guidedDraft(s, en) : undefined), [s, en])
  const experiment = useExperiments(s, run, draft, en)
  const preview = experiment.selected
  const shown = preview?.scenario ?? s
  const output = preview?.run ?? run
  const simple = view === 'des' && !!draft && !manual
  useEffect(() => {
    if (retryJob || error) failure.current?.scrollIntoView({ block: 'nearest' })
  }, [retryJob, error])
  function cancel() {
    current.current?.()
    current.current = null
    setRetryJob(undefined)
    progress('')
  }
  function start(job: Job) {
    cancel()
    fail('')
    note('')
    progress('…')
    current.current = startJob(
      job,
      (data) => {
        if (data.progress) {
          progress(data.progress.join(' / '))
          return
        }
        cancel()
        if (data.error) fail(data.error)
        else if (data.run && data.run.scenarioId === preview?.scenario.id) experiment.enrich(data.run)
        else if (data.run) result(data.run)
        else if (data.rows) compare(data.rows)
      },
      () => {
        cancel()
        setRetryJob(job)
      },
    )
  }
  function compute(a: Scenario, replication = 1) {
    const check = scenarioSchema.safeParse(a)
    if (!check.success) {
      fail(validation(a, en))
      return
    }
    if (a.id !== preview?.scenario.id) result(undefined)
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
  function open(q: Project, auto = false, target?: View, origin: Origin = 'change', previous?: TabState) {
    const restoringExample = deleted?.kind === 'project' && deleted.data.project.projectId === q.projectId
    if (entry !== 'example' && origin !== 'example' && !restoringExample && q.projectId !== p?.projectId)
      hold(undefined)
    clear()
    close()
    setResumedForm(undefined)
    session.activate(q, origin)
    enter(undefined)
    setManual(false)
    toggle(false)
    const selected = q.scenarios.find((x) => x.id === q.activeId)
    const sameProject = p?.projectId === q.projectId
    const defaultMethod = q.scenarios.length && q.scenarios.every((a) => a.mode === 'quick') ? 'quick' : 'des'
    const comparison = previous?.comparisonMethod ?? (sameProject ? comparisonMethod : defaultMethod)
    const nextView = selected ? (target ?? selected.mode) : 'des'
    const reportMethod = previous?.method ?? (origin === 'selection' ? method : (selected?.mode ?? 'des'))
    const nextMethod = nextView === 'compare' ? comparison : nextView === 'report' ? reportMethod : nextView
    const active = selected && forMethod(selected, nextMethod)
    setComparisonMethod(comparison)
    setMethod(nextMethod)
    tab(nextView)
    if (active && target === 'compare') {
      start(comparisonJob(q, active))
      return
    }
    if (
      active &&
      (auto || target === 'report' || (active.mode === 'des' && active.guide && guidedDraft(active)))
    )
      compute(active)
  }
  function resume(q: Project, previous?: TabState, temporary = false) {
    const activeId = previous?.activeId
    if (activeId && q.scenarios.some((a) => a.id === activeId)) q = { ...q, activeId }
    open(
      q,
      previous?.calculated || q.scenarios.every((x) => x.sourceType === 'synthetic'),
      previous?.view,
      temporary ? 'example' : 'stored',
      previous,
    )
    setManual(previous?.manual ?? false)
    window.scrollTo(0, 0)
  }
  function leaveProject() {
    clear()
    setManual(false)
    window.scrollTo(0, 0)
  }
  useTabReload(
    () =>
      p === undefined
        ? undefined
        : {
            projectId: p?.projectId,
            example,
            activeId: p?.activeId,
            revision: p?.revision,
            view,
            method,
            comparisonMethod,
            manual,
            calculated: !!run,
            form: entry && wizard.current ? { entry, progress: wizard.current } : undefined,
            held,
          },
    ({ project, previous, temporary, form, held, failed }) => {
      if (project && previous) resume(project, previous, temporary)
      else session.showWelcome(project)
      if (failed) session.saveFail(true)
      if (form) {
        enter(form.entry)
        setResumedForm(form.progress)
      }
      if (held) hold(held)
    },
    () => current.current?.(),
  )
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'th'
    setPreference('qa2.lang', en ? 'en' : 'th')
  }, [en])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => note(''), 4000)
    return () => clearTimeout(id)
  }, [notice])
  function leaveWizard(target: Exit) {
    if (target === 'manual') return projects('new')
    if (target === 'own') return begin('new')
    setResumedForm(undefined)
    const back = entry === 'example' && held
    enter(back ? 'new' : undefined)
    if (!back) hold(undefined)
    fail('')
    window.scrollTo(0, 0)
  }
  if (p === undefined)
    return (
      <main>
        <p>{t('กำลังเตรียมหน้าทำงาน', 'Loading workspace')}…</p>
      </main>
    )
  function projects(action = '') {
    if (conflict) return setConflict('prompt')
    setInitial(action)
    popup('projects')
  }
  function begin(target: Entry) {
    if (conflict) return setConflict('prompt')
    setResumedForm(undefined)
    if (target === 'example') hold(wizard.current ?? undefined)
    close()
    cancel()
    fail('')
    enter(target)
  }
  const loadExample = () =>
    conflict ? setConflict('prompt') : open(examples(en), true, undefined, 'example')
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
  const storageWarning = session.saveError && (
    <Warning>
      {t('ไม่สามารถบันทึกในเบราว์เซอร์ โปรดสำรอง JSON', 'Browser storage unavailable. Back up JSON.')}
    </Warning>
  )
  const undoNotice = deleted && (
    <UndoNotice
      kind={deleted.kind}
      en={en}
      undo={session.undo}
      busy={session.undoing}
      dismiss={session.dismissUndo}
    />
  )
  const projectDialog = modal === 'projects' && (
    <Projects
      p={p}
      en={en}
      close={close}
      open={open}
      demo={loadExample}
      remove={session.remove}
      openStored={(q) => open(q, false, undefined, 'stored')}
      initial={initial}
      guided={() => begin('new')}
    />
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
      {!entry && output && <span>{output.runId}</span>}
    </footer>
  )
  if (entry)
    return (
      <>
        <GuidedEntry
          entry={entry}
          wizard={wizard}
          resume={resumedForm ?? (entry === 'new' ? held : undefined)}
          draft={draft}
          en={en}
          p={p}
          s={s}
          busy={!!busy}
          warning={storageWarning}
          languageButton={languageButton}
          onRun={(q, origin) => open(q, true, undefined, origin)}
          onLeave={leaveWizard}
          onExample={() => begin('example')}
          dismissDialog={modal ? close : undefined}
        />
        {projectDialog}
      </>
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
          {undoNotice}
          <Welcome
            en={en}
            hasDraft={!!held}
            create={() => begin('new')}
            load={() => projects()}
            demo={loadExample}
            latest={latest && { name: latest.name, resume: session.continueProject }}
          />
          {footer}
        </main>
        {projectDialog}
      </>
    )
  const project = p
  const full = isFull(project)
  const valid = projectSchema.safeParse(project).success,
    issue = s && !valid && view !== 'quick' ? validation(s, en) : ''
  function update(a: Scenario, b = project) {
    if (a === s && b === project) return a
    clear()
    if (
      a.guide &&
      (a.des !== s?.des || a.demandImport !== s?.demandImport) &&
      scenarioSchema.safeParse(a).success &&
      !guidedDraft(a)
    ) {
      a = { ...a, guide: undefined }
    }
    if (lastValid.current && scenarioSchema.safeParse(a).success) a = refreshTrial(lastValid.current, a)
    session.setProject(snapshot(b, a))
    return a
  }
  function add(a: Scenario) {
    if (full) {
      fail(t('โครงการนี้มีครบ 500 ทางเลือกแล้ว', 'The project already has 500 scenarios.'))
      return
    }
    const suffix = ' (' + (project.scenarios.length + 1) + ')'
    const next = {
      ...structuredClone(a),
      id: crypto.randomUUID(),
      parentId: s!.id,
      name: a.id === s?.id ? a.name.slice(0, 256 - suffix.length) + suffix : a.name,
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
    if (!output?.des || step.runId !== output.runId) return
    const enriched = { ...output, trace: [...output.trace.filter((x) => x.stepId !== step.stepId), step] }
    if (preview) experiment.enrich(enriched)
    else result(enriched)
    inspect(step.stepId)
  }
  function evaluate(c: Criterion, grid?: Grid) {
    if (!s) return
    const next = { ...s, criterion: c }
    if (JSON.stringify(s.criterion) !== JSON.stringify(c)) update(next)
    compare([])
    start(comparisonJob(project, next, grid))
  }
  function chooseComparison(mode: Method) {
    if (!stored) return
    if (mode !== method) clear()
    setMethod(mode)
    setComparisonMethod(mode)
    start(comparisonJob(project, forMethod(stored, mode)))
  }
  function navigate(v: View) {
    if (!s || !stored || !valid || busy) return
    setRetryJob(undefined)
    fail('')
    if (v === 'compare' || v === 'quick') experiment.reset()
    if (v === 'des' || v === 'quick') {
      if (s.mode !== v) {
        clear()
        setMethod(v)
        compute(forMethod(stored, v))
      } else if (!run) compute(s)
    } else if (v === 'compare' && (method !== comparisonMethod || !rows.length)) {
      chooseComparison(comparisonMethod)
    } else if (v === 'report' && !run) compute(s)
    tab(v)
    toggle(false)
    window.scrollTo(0, 0)
  }
  function editBase() {
    if (!s || busy) return
    if (s.mode === 'des' && draft && !manual) {
      begin('edit')
      return
    }
    navigate(s.mode)
    toggle(true)
    requestAnimationFrame(() => {
      const panel = document.querySelector('.workspace .setup, .workspace .q-settings')
      panel?.querySelector<HTMLElement>('select')?.focus({ preventScroll: true })
      panel?.scrollIntoView({ block: 'start' })
    })
  }
  function findIssue() {
    toggle(true)
    requestAnimationFrame(() => {
      const panel = document.querySelector('.workspace .setup, .workspace .q-settings')
      const target = panel?.querySelector<HTMLElement>('[aria-invalid="true"], input:invalid')
      target?.focus({ preventScroll: true })
      const field = target?.closest('.field, .service-input') ?? panel
      field?.scrollIntoView({ block: target ? 'center' : 'start' })
    })
  }
  const title = {
    des: t('แถวคอยหน้าไม้กั้น', 'Gate queue'),
    compare: t('เปรียบเทียบทางเลือก', 'Compare alternatives'),
    report: t('ตัวอย่างก่อนพิมพ์', 'Report preview'),
    quick: t('วิเคราะห์ด้วยสมการ', 'Quick analysis'),
  }
  const period = s ? timeLabel(s, s.des.duration, true) : ''
  // A selected event or histogram bin may exist only in the previous simulation.
  const scope =
    report.metric &&
    !output?.trace.some((step) => step.stepId === report.metric || step.metricId === report.metric)
      ? { ...report, metric: undefined }
      : report
  // Exports must identify the inputs used by this run, including the method-specific criterion.
  const runProject =
    s && s !== stored
      ? { ...project, scenarios: project.scenarios.map((a) => (a.id === s.id ? s : a)) }
      : project
  const context: ReportContext | undefined = preview
    ? {
        ...scope,
        run: preview.run,
        project: previewProject(project, preview.scenario),
        comparison: [],
        en,
      }
    : run && s && run.scenarioId === s.id
      ? { ...scope, run, project: runProject, comparison: rows, en }
      : undefined
  const detailsCtx =
    context ??
    (comparison
      ? {
          project: runProject,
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
      <WorkspaceHeader
        en={en}
        view={view}
        navigate={navigate}
        projects={projects}
        disabled={!s || !valid || !!busy || experiment.pending}
        blockReport={full && !!preview}
        save={valid && !preview ? () => session.saveProject(project, true) : undefined}
      >
        {languageButton}
      </WorkspaceHeader>
      <main className={simple ? 'guided-results' : undefined}>
        {notice && (
          <div role="status" className="toast">
            {notice}
          </div>
        )}
        {storageWarning}
        {undoNotice}
        {conflict && (
          <div role="alert" className="notice warn spread wrap">
            {t(
              'ยังไม่ได้บันทึกงานในแท็บนี้ มีการแก้โครงการในอีกแท็บ',
              'Unsaved changes. Another tab changed this project.',
            )}
            <button onClick={() => setConflict('prompt')}>{t('เลือกวิธีบันทึก', 'Resolve conflict')}</button>
          </div>
        )}
        {conflict === 'prompt' && (
          <ProjectConflict
            project={project}
            en={en}
            close={() => setConflict('paused')}
            openStored={resume}
          />
        )}
        {s && !valid && (
          <div className="notice warn spread wrap input-issue" role="status">
            <span>
              {view === 'quick'
                ? t(
                    'แก้ช่องที่แจ้งเตือนก่อนคำนวณหรือเปลี่ยนเมนู',
                    'Correct the highlighted fields before calculating or switching menus.',
                  )
                : issue || t('กรุณาตรวจชื่อโครงการและทางเลือก', 'Check project and scenario names.')}
            </span>
            <button className="outline" onClick={findIssue}>
              {t('ไปที่ช่องที่ต้องแก้', 'Go to input')}
            </button>
          </div>
        )}
        {!s ? (
          <section className="blank panel">
            <h1>{p.name}</h1>
            <p>
              {t(
                'เริ่มจากประตู ช่วงเวลา และจำนวนรถ หรือสร้างทางเลือกเพื่อกำหนดค่าเอง',
                'Create a scenario and specify the gate, period, demand and sources.',
              )}
            </p>
            <div className="row wrap">
              <button className="primary" onClick={() => begin('append')}>
                <ListChecks />
                {t('กรอกทีละขั้น', 'Guided entry')}
              </button>
              <button className="outline" onClick={() => projects('create')}>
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
                  <button disabled={!!preview} onClick={() => popup('meta')}>
                    {p.name}
                  </button>
                  <span>/</span>
                  <button disabled={!!preview} onClick={() => popup('meta')}>
                    {gateLabel(s.gateId, en)}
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
                <h1>{simple ? t('สรุปผลแถวรถ', 'Queue summary') : title[view]}</h1>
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
                      open({ ...project, activeId: e.target.value }, true, view, 'selection')
                    }}
                  >
                    {p.scenarios.map((x) => (
                      <option key={x.id} value={x.id}>
                        {scenarioLabel(forMethod(x, method), en)}
                      </option>
                    ))}
                  </select>
                  <button
                    title={t('ทำสำเนาทางเลือก', 'Duplicate scenario')}
                    aria-label={t('ทำสำเนาทางเลือก', 'Duplicate scenario')}
                    disabled={!valid || !!busy || !!preview || full}
                    onClick={() => projects('duplicate')}
                  >
                    <Copy />
                  </button>
                </div>
                <button
                  className="outline period"
                  disabled={!!preview}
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
                  <>
                    <ReportOptionsButton ctx={context} />
                    <button
                      className="primary"
                      data-testid="open-export"
                      disabled={!valid || report.sections?.length === 0}
                      onClick={() => popup('export')}
                    >
                      <Download />
                      {t('ส่งออกรายงาน', 'Export report')}
                    </button>
                  </>
                ) : view === 'compare' ? (
                  <>
                    <button
                      className="outline mobile-toggle"
                      aria-controls="compare-criteria"
                      onClick={() => {
                        const panel = document.getElementById('compare-criteria')
                        panel?.focus({ preventScroll: true })
                        panel?.scrollIntoView({ block: 'start' })
                      }}
                    >
                      <SlidersHorizontal />
                      {t('เงื่อนไขการออกแบบ', 'Design criteria')}
                    </button>
                    <button className="primary" disabled={!valid || full} onClick={() => add(s)}>
                      <Plus />
                      {t('เพิ่มทางเลือก', 'Add alternative')}
                    </button>
                  </>
                ) : simple && run?.des ? (
                  <button
                    className="primary"
                    data-testid="edit-guided"
                    disabled={!!preview}
                    onClick={() => begin('edit')}
                  >
                    <Pencil />
                    {t('แก้ข้อมูล', 'Edit inputs')}
                  </button>
                ) : (
                  <button
                    className="primary"
                    data-testid="run"
                    disabled={!valid || !!preview}
                    onClick={() => compute(s)}
                  >
                    <Play />
                    {view === 'quick' ? t('คำนวณ', 'Calculate') : t('เริ่มจำลอง', 'Run simulation')}
                  </button>
                )}
                {view === 'des' && !simple && (
                  <button
                    className="mobile-toggle outline"
                    disabled={!!preview}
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
            {s.sourceType === 'synthetic' && (
              <DemoNotice s={s} temporary={!!example} resume={!!held} en={en} create={() => begin('new')} />
            )}
            {full && (
              <Warning>
                {t(
                  'โครงการนี้มีครบ 500 ทางเลือกแล้ว หากดูผลทดลองอยู่ ให้กลับไปค่าเดิมก่อนส่งออกรายงาน',
                  'This project has 500 scenarios. Return to the baseline before exporting a report.',
                )}
              </Warning>
            )}
            {preview && (
              <TrialActions
                en={en}
                scenario={preview.scenario}
                reset={() => {
                  experiment.reset()
                  configure({ summary: true })
                }}
                disabled={!!busy || full}
                save={() => add(preview.scenario)}
              />
            )}
            {simple && shown && (
              <div className="guide-toolbar">
                <span>{arrivalDescription(shown, en)}</span>
                <button
                  disabled={!!busy || !!preview}
                  onClick={() => {
                    setManual(true)
                    toggle(true)
                  }}
                >
                  <Settings2 />
                  {t('ตั้งค่าแบบละเอียด', 'Detailed settings')}
                </button>
              </div>
            )}
            {(retryJob || error) && (
              <div className="notice warn spread wrap input-issue" ref={failure} role="alert">
                <span>
                  {retryJob
                    ? t(
                        'เปิดส่วนคำนวณไม่สำเร็จ ข้อมูลที่กรอกยังอยู่ ลองตรวจการเชื่อมต่อแล้วกดอีกครั้ง',
                        'Could not start the calculation. Your inputs are intact. Check your connection and try again.',
                      )
                    : error}
                </span>
                {retryJob && (
                  <button className="outline" onClick={() => start(retryJob)}>
                    {t('ลองอีกครั้ง', 'Try again')}
                  </button>
                )}
              </div>
            )}
            <div
              className={
                'workspace page-' + view + (mobile ? ' editing' : '') + (simple ? ' guided-mode' : '')
              }
              key={s.id}
            >
              {view === 'des' && (
                <>
                  {!simple && (
                    <Inputs
                      previewing={!!preview}
                      s={s}
                      change={update}
                      en={en}
                      guided={
                        draft
                          ? () => {
                              setManual(false)
                              toggle(false)
                              if (!run) begin('edit')
                            }
                          : undefined
                      }
                      example={usesGateTemplate(s) && !draft ? () => begin('example') : undefined}
                      run={() => compute(s)}
                      disabled={!!busy || !valid}
                      advanced={() => popup('advanced')}
                      load={() => popup('import')}
                    />
                  )}
                  <div className="stack work-stack" inert={!!preview && !!busy}>
                    {output?.des && shown ? (
                      <Replay
                        comparisonPanel={experiment.chart}
                        key={output.runId}
                        s={shown}
                        r={output.des}
                        en={en}
                        onSampling={preview ? undefined : () => popup('sampling')}
                        sidePanel={
                          simple && experiment.panel ? (
                            <aside className="panel try-rate">{experiment.panel}</aside>
                          ) : undefined
                        }
                        trialPanel={!simple ? experiment.panel : undefined}
                        rerun={(i) => compute(shown, i)}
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
                  editOnOpen={mobile}
                  busy={!!busy}
                  onSimulation={() => navigate('des')}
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
                  chooseMethod={chooseComparison}
                  excluded={project.scenarios.filter((a) => !compatible(a, s)).length}
                  en={en}
                  rows={rows}
                  evaluate={evaluate}
                  busy={!!busy}
                  add={add}
                  inspect={(row) => inspect('delta', row)}
                  edit={editBase}
                  onDraftChange={() => {
                    setRetryJob(undefined)
                    fail('')
                  }}
                />
              )}
              {view === 'report' &&
                (context ? (
                  <ReportView
                    ctx={context}
                    config={format}
                    apply={(change, f) => {
                      configure({ ...scope, ...change })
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
      {s && (modal === 'advanced' || modal === 'sampling') && (
        <Advanced sampling={modal === 'sampling'} s={s} en={en} change={update} close={close} />
      )}
      {s && modal === 'import' && <DemandImport s={s} en={en} change={update} close={close} />}
      {s && modal === 'meta' && (
        <Metadata
          p={p}
          s={s}
          en={en}
          close={close}
          apply={(q, a) => {
            const next = update(a, q)
            close()
            tab(a.mode)
            if (next.mode === 'des' && next.guide && guidedDraft(next)) compute(next)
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
            if (preview && full) {
              close()
              return
            }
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
