import { useEffect, useRef, useState } from 'react'
import { ZodError } from 'zod'
import { Copy, Download, FolderOpen, Plus, RefreshCw, Save, Trash2, Undo2, X } from 'lucide-react'
import { newProject, parseProject, projectSchema, scenario, type Project, type Scenario } from './domain'
import { getPreference, jsonBackup, projectWriter, recent, restore } from './store'
import { scenarioLabel } from './scenarioLabel'
import { Dialog, Field, Warning, translate } from './ui'
import { isFull } from './guided/alternatives'

type Kind = 'project' | 'scenario'

export function UndoNotice({
  kind,
  en,
  undo,
  busy,
  dismiss,
}: {
  kind: Kind
  en: boolean
  undo: () => void
  busy: boolean
  dismiss: () => void
}) {
  const t = translate(en)
  return (
    <div className="notice undo-notice row" role="status">
      <span>
        {kind === 'project' ? t('ลบโครงการแล้ว', 'Project deleted') : t('ลบทางเลือกแล้ว', 'Scenario deleted')}
      </span>
      <button disabled={busy} onClick={undo}>
        <Undo2 />
        {t('เลิกทำ', 'Undo')}
      </button>
      <button disabled={busy} onClick={dismiss} aria-label={t('ปิดการแจ้งเตือน', 'Dismiss')}>
        <X />
      </button>
    </div>
  )
}

export function ProjectConflict({
  project,
  en,
  openStored,
  close,
}: {
  project: Project
  en: boolean
  openStored: (p: Project) => void
  close: () => void
}) {
  const t = translate(en)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<'deleted' | 'storage'>()
  const valid = projectSchema.safeParse(project).success
  async function resolve(copy: boolean) {
    setBusy(true)
    try {
      if (copy) {
        const name = project.name.slice(0, 246) + t(' (สำเนา)', ' (copy)')
        const q = { ...project, name, projectId: crypto.randomUUID(), revision: 1 }
        if (!(await projectWriter()(q))) throw Error('COPY_FAILED')
        openStored(q)
      } else {
        const q = await restore(project.projectId)
        if (!q || q.projectId !== project.projectId) {
          setFailed('deleted')
          setBusy(false)
          return
        }
        openStored(q)
      }
    } catch {
      setFailed('storage')
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('โครงการถูกแก้ไขในอีกแท็บ', 'Project changed in another tab')}
      close={() => !busy && close()}
    >
      <p>
        <strong>{project.name}</strong>
      </p>
      <p>
        {t(
          'หยุดบันทึกอัตโนมัติแล้ว เก็บงานในแท็บนี้เป็นสำเนาเพื่อรักษาทั้งสองชุด หรือโหลดข้อมูลล่าสุดเพื่อทิ้งการแก้ไขในแท็บนี้',
          'Autosave is paused. Save a copy to keep both versions, or load the latest version to discard your changes in this tab.',
        )}
      </p>
      {!valid && (
        <Warning>{t('กลับไปแก้ข้อมูลก่อนบันทึกสำเนา', 'Correct the inputs before saving a copy.')}</Warning>
      )}
      {failed && (
        <Warning>
          {failed === 'deleted'
            ? t(
                'โครงการนี้ถูกลบไปแล้ว บันทึกเป็นสำเนาหรือสำรอง JSON เพื่อเก็บข้อมูลในแท็บนี้',
                'This project was deleted. Save a copy or back up JSON to keep the work in this tab.',
              )
            : t('เข้าถึงโครงการไม่ได้ ลองอีกครั้งหรือสำรอง JSON', 'Storage unavailable. Retry or back up JSON.')}
        </Warning>
      )}
      <div className="actions">
        <button className="primary" disabled={busy || !valid} onClick={() => resolve(true)}>
          {t('บันทึกเป็นสำเนา', 'Save as copy')}
        </button>
        <button disabled={busy} onClick={() => resolve(false)}>
          {t('โหลดข้อมูลล่าสุด', 'Load latest')}
        </button>
        <button disabled={busy || !valid} onClick={() => jsonBackup(project)}>
          {t('สำรอง JSON', 'Back up JSON')}
        </button>
      </div>
    </Dialog>
  )
}

export function Projects({
  p,
  en,
  close,
  open,
  openStored,
  guided,
  hasDraft,
  demo,
  remove,
  initial = '',
}: {
  p: Project | null
  en: boolean
  close: () => void
  open: (p: Project, run?: boolean) => void
  openStored: (p: Project) => void
  guided: () => void
  hasDraft: boolean
  demo: () => void
  remove: (kind: Kind, target: Project) => Promise<boolean>
  initial?: string
}) {
  const s = p?.scenarios.find((x) => x.id === p.activeId)
  const legacy = getPreference('qa2.legacyBackup') ?? getPreference('queueingScenarios')
  const [all, set] = useState<Project[]>([]),
    t = translate(en),
    [error, fail] = useState<{ message: string; detail?: string }>(),
    [action, mode] = useState(initial),
    [name, edit] = useState(initial === 'duplicate' && s ? scenarioLabel(s, en) + ' (2)' : '')
  const picker = useRef<HTMLDivElement>(null)
  const [pending, ask] = useState<{ kind: Kind; target: Project }>()
  const [busy, setBusy] = useState(false)
  const historyError = t('อ่านรายการโครงการในเครื่องไม่ได้', 'Could not read projects on this device.')
  useEffect(() => {
    recent()
      .then((x) => set(x.all))
      .catch(() => fail({ message: historyError }))
  }, [historyError])
  useEffect(() => {
    if (error) picker.current?.scrollIntoView({ block: 'center' })
  }, [error])
  const retained = p ? t(' โครงการเดิมยังอยู่', ' Current project retained.') : ''
  const retry = t(' เลือกไฟล์สำรอง JSON ของ Queueing Analyzer', ' Choose a Queueing Analyzer JSON backup.')
  const available = !!p && projectSchema.safeParse(p).success
  const full = !!p && isFull(p)
  function load(v: unknown) {
    try {
      const pr = parseProject(v)
      pr.projectId = crypto.randomUUID()
      open(pr, false)
    } catch (e) {
      const issue = e instanceof ZodError ? e.issues[0] : undefined
      fail({
        message: t('เปิดโครงการนี้ไม่ได้', 'Cannot open this project.') + retained + retry,
        detail: issue && [issue.path.join('.'), issue.code].filter(Boolean).join(' · '),
      })
    }
  }
  async function loadStored(projectId: string) {
    try {
      const q = await restore(projectId)
      if (!q || q.projectId !== projectId) throw Error('PROJECT_UNAVAILABLE')
      openStored(q)
    } catch {
      fail({ message: historyError })
    }
  }
  function submit() {
    const title = name.trim()
    if (!title) return
    if (action === 'new') return open(newProject(title))
    if (!p) return
    if (action === 'copy') open({ ...p, name: title, projectId: crypto.randomUUID(), revision: 1 }, false)
    else if (action === 'rename') {
      if (title === p.name) return close()
      open({ ...p, name: title, revision: p.revision + 1 }, false)
    } else {
      if (full) return
      const next: Scenario =
        action === 'duplicate' && s
          ? { ...structuredClone(s), name: title, id: crypto.randomUUID(), parentId: s.id }
          : scenario(title)
      open({ ...p, scenarios: [...p.scenarios, next], activeId: next.id, revision: p.revision + 1 }, false)
    }
  }
  const actions: Record<string, string> = {
    new: t('โครงการใหม่', 'New project'),
    copy: t('บันทึกเป็น / ทำสำเนาโครงการ', 'Save as / duplicate project'),
    rename: t('เปลี่ยนชื่อโครงการ', 'Rename project'),
    create: t('สร้างทางเลือก', 'New scenario'),
    duplicate: t('ทำสำเนาทางเลือก', 'Duplicate scenario'),
  }
  const deleteScenario = t('ลบทางเลือก', 'Delete scenario')
  const deleteProject = t('ลบโครงการ', 'Delete project')
  if (pending) {
    const { kind, target } = pending
    const title = kind === 'project' ? deleteProject : deleteScenario
    const cancel = () => {
      if (busy) return
      ask(undefined)
      fail(undefined)
    }
    async function confirmDeletion() {
      setBusy(true)
      try {
        if (!(await remove(kind, target))) {
          fail({
            message: t(
              'ข้อมูลอาจเปลี่ยนไป กรุณาปิดแล้วเปิดรายการอีกครั้ง',
              'Data may have changed. Close and reopen the project list.',
            ),
          })
        }
      } catch {
        fail({ message: t('ลบข้อมูลในเครื่องไม่ได้ ลองอีกครั้ง', 'Could not delete local data. Try again.') })
      } finally {
        setBusy(false)
      }
    }
    return (
      <Dialog key="delete" title={title} close={cancel}>
        <h3>
          {kind === 'scenario' && s
            ? scenarioLabel(s, en)
            : target.name + ' · r' + target.revision + ' · ' + target.projectId.slice(0, 5)}
        </h3>
        <p>
          {kind === 'project'
            ? t(
                'ลบโครงการนี้และทุกทางเลือกออกจากเบราว์เซอร์นี้ไหม',
                'Delete this project and all its scenarios from this browser?',
              )
            : t('ลบทางเลือกนี้ออกจากโครงการไหม', 'Delete this scenario from the project?')}
        </p>
        <small>
          {t(
            'เลิกทำได้ก่อนแก้ข้อมูล เปิดโครงการอื่น หรือโหลดหน้าใหม่',
            'You can undo before editing, opening another project or reloading.',
          )}
        </small>
        {error && <Warning>{error.message}</Warning>}
        <div className="actions">
          <button disabled={busy} onClick={cancel}>
            {t('ยกเลิก', 'Cancel')}
          </button>
          <button className="delete-action" disabled={busy} onClick={confirmDeletion}>
            <Trash2 />
            {title}
          </button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog
      title={
        p
          ? t('จัดการโครงการ', 'Projects')
          : action === 'new'
            ? actions.new
            : t('เปิดโครงการเดิม', 'Open project')
      }
      close={close}
    >
      <small>
        {t(
          'บันทึกอัตโนมัติเฉพาะข้อมูลที่ถูกต้องในเบราว์เซอร์นี้ สำรอง JSON ก่อนล้างข้อมูล',
          'Valid inputs autosave in this browser. Back up JSON before clearing site data.',
        )}
      </small>
      {full && (
        <Warning>
          {t(
            'โครงการนี้มีครบ 500 ทางเลือกแล้ว สร้างโครงการใหม่เพื่อเพิ่มทางเลือก',
            'This project has 500 scenarios. Start a new project for additional scenarios.',
          )}
        </Warning>
      )}
      {action ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          {p && <h3>{actions[action]}</h3>}
          <Field name={t('ชื่อ', 'Name')} value={name} set={edit} />
          {name.length > 256 && (
            <Warning>{t('ตั้งชื่อไม่เกิน 256 ตัวอักษร', 'Use at most 256 characters for the name.')}</Warning>
          )}
          <div className="actions">
            <button type="button" onClick={() => (p ? mode('') : close())}>
              {t('ย้อนกลับ', 'Back')}
            </button>
            <button disabled={!name.trim() || name.length > 256} type="submit" className="primary">
              <Save />
              {t('บันทึก', 'Save')}
            </button>
          </div>
        </form>
      ) : (
        <>
          {p && (
            <div className="project-actions">
              {Object.entries(actions).map(([k, v]) => (
                <button
                  key={k}
                  disabled={
                    k !== 'new' &&
                    (!available ||
                      (k === 'duplicate' && !s) ||
                      (full && (k === 'create' || k === 'duplicate')))
                  }
                  onClick={() => {
                    if (k === 'new') return guided()
                    fail(undefined)
                    mode(k)
                    edit(
                      k === 'rename'
                        ? p.name
                        : k === 'copy'
                          ? p.name + ' (2)'
                          : k === 'duplicate'
                            ? scenarioLabel(s!, en) + ' (2)'
                            : '',
                    )
                  }}
                >
                  {k === 'duplicate' || k === 'copy' ? <Copy /> : <Plus />}
                  {k === 'new' && hasDraft ? t('กลับไปข้อมูลของฉัน', 'Back to my inputs') : v}
                </button>
              ))}
              <button onClick={() => jsonBackup(p)} disabled={!available}>
                <Download />
                {t('สำรองโครงการ JSON', 'Back up project JSON')}
              </button>
              <button onClick={demo}>
                <FolderOpen />
                {t('เปิดตัวอย่างหน้าไม้กั้น', 'Open gate example')}
              </button>
              {s && (
                <button
                  className="delete-action"
                  disabled={!available}
                  onClick={() => {
                    fail(undefined)
                    ask({ kind: 'scenario', target: p })
                  }}
                >
                  <Trash2 />
                  {deleteScenario}
                </button>
              )}
              <button
                onClick={() => {
                  if (confirm(t('ล้างทางเลือกในโครงการนี้และเริ่มใหม่หรือไม่', 'Clear this project and start again?')))
                    open({ ...newProject(p.name), projectId: p.projectId, revision: p.revision + 1 })
                }}
              >
                <RefreshCw />
                {t('รีเซ็ตโครงการ', 'Reset project')}
              </button>
            </div>
          )}
          <div ref={picker}>
            <h3>{t('เปิด JSON หรือไฟล์รุ่นเดิม', 'Open project or legacy JSON')}</h3>
            <input
              aria-label="JSON"
              data-testid="import-json"
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.currentTarget.files?.[0]
                if (!f) return
                e.currentTarget.value = ''
                try {
                  load(JSON.parse(await f.text()))
                } catch {
                  fail({ message: t('อ่านไฟล์ JSON นี้ไม่ได้', 'Invalid JSON.') + retained + retry })
                }
              }}
            />
            {error && <Warning>{error.message}</Warning>}
            {error?.detail && (
              <details>
                <summary>{t('รายละเอียดทางเทคนิค', 'Technical details')}</summary>
                <code>{error.detail}</code>
              </details>
            )}
          </div>
          {legacy && (
            <button
              onClick={() => {
                try {
                  load(JSON.parse(legacy))
                } catch {
                  fail({ message: t('อ่านไฟล์ JSON รุ่นเดิมไม่ได้', 'Invalid legacy JSON.') + retained + retry })
                }
              }}
            >
              queueingScenarios
            </button>
          )}
          {!!all.length && <h3>{t('โครงการในเครื่อง', 'On this device')}</h3>}
          <div className="project-list">
            {all.map((x) => (
              <div key={x.projectId}>
                <button onClick={() => loadStored(x.projectId)}>
                  <FolderOpen />
                  {x.name} · r{x.revision} · {x.projectId.slice(0, 5)}
                </button>
                <button
                  className="delete-action"
                  aria-label={[deleteProject, x.name, x.projectId.slice(0, 5)].join(' · ')}
                  title={deleteProject}
                  disabled={x.projectId === p?.projectId && !available}
                  onClick={() => {
                    fail(undefined)
                    ask({ kind: 'project', target: x })
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
