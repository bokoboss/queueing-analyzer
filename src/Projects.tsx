import { useEffect, useState } from 'react'
import { Copy, Download, FolderOpen, Plus, RefreshCw, Save } from 'lucide-react'
import {
  examples,
  newProject,
  parseProject,
  projectSchema,
  scenario,
  type Project,
  type Scenario,
} from './domain'
import { jsonBackup, recent } from './store'
import { Dialog, Field, Warning, translate } from './ui'

export function Projects({
  p,
  en,
  close,
  open,
  initial = '',
}: {
  p: Project
  en: boolean
  close: () => void
  open: (p: Project, run?: boolean) => void
  initial?: string
}) {
  const [all, set] = useState<Project[]>([]),
    t = translate(en),
    [error, fail] = useState(''),
    [action, mode] = useState(initial),
    [name, edit] = useState(initial ? p.name : '')
  const s = p.scenarios.find((x) => x.id === p.activeId)
  useEffect(() => {
    recent()
      .then((x) => set(x.all))
      .catch((e) => fail(String(e)))
  }, [])
  const available = projectSchema.safeParse(p).success
  function load(v: unknown, imported = false) {
    try {
      const pr = parseProject(v)
      if (imported) pr.projectId = crypto.randomUUID()
      open(pr, false)
    } catch (e) {
      fail(
        t('เปิดไม่ได้ โครงการเดิมยังอยู่ · ', 'Cannot open. Current project retained. ') + String(e).slice(0, 500),
      )
    }
  }
  function submit() {
    const title = name.trim()
    if (!title) return
    if (action === 'new') open(newProject(title))
    else if (action === 'copy')
      open({ ...p, name: title, projectId: crypto.randomUUID(), revision: 1 }, false)
    else if (action === 'rename') open({ ...p, name: title, revision: p.revision + 1 }, false)
    else {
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
  return (
    <Dialog title={t('จัดการโครงการ', 'Projects')} close={close}>
      <small>
        {t(
          'บันทึกอัตโนมัติเฉพาะข้อมูลที่ถูกต้องในเบราว์เซอร์นี้ สำรอง JSON ก่อนล้างข้อมูล',
          'Valid inputs autosave in this browser. Back up JSON before clearing site data.',
        )}
      </small>
      {error && <Warning>{error}</Warning>}
      {action ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <h3>{actions[action]}</h3>
          <Field name={t('ชื่อ', 'Name')} value={name} set={edit} />
          <div className="actions">
            <button type="button" onClick={() => mode('')}>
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
          <div className="project-actions">
            {Object.entries(actions).map(([k, v]) => (
              <button
                key={k}
                disabled={k !== 'new' && (!available || (k === 'duplicate' && !s))}
                onClick={() => {
                  mode(k)
                  edit(
                    k === 'rename'
                      ? p.name
                      : k === 'copy'
                        ? p.name + ' (2)'
                        : k === 'duplicate'
                          ? s!.name + ' (2)'
                          : '',
                  )
                }}
              >
                {k === 'duplicate' || k === 'copy' ? <Copy /> : <Plus />}
                {v}
              </button>
            ))}
            <button onClick={() => jsonBackup(p)} disabled={!available}>
              <Download />
              {t('สำรองโครงการ JSON', 'Back up project JSON')}
            </button>
            <button onClick={() => open(examples(en), true)}>
              <FolderOpen />
              {t('เปิดตัวอย่าง', 'Open example')} G08 / G06 / G04 / G03
            </button>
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
          <h3>{t('เปิด JSON หรือไฟล์รุ่นเดิม', 'Open project or legacy JSON')}</h3>
          <input
            aria-label="JSON"
            data-testid="import-json"
            type="file"
            accept=".json"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                load(JSON.parse(await f.text()), true)
              } catch {
                fail(t('ไฟล์ JSON เสีย โครงการเดิมยังอยู่', 'Invalid JSON. Current project retained.'))
              }
            }}
          />
          {localStorage.getItem('qa2.legacyBackup') && (
            <button
              onClick={() => {
                try {
                  load(JSON.parse(localStorage.getItem('qa2.legacyBackup')!), true)
                } catch {
                  fail('Legacy JSON')
                }
              }}
            >
              queueingScenarios
            </button>
          )}
          <h3>{t('โครงการในเครื่อง', 'On this device')}</h3>
          <div className="project-actions">
            {all.map((x) => (
              <button key={x.projectId} onClick={() => load(x)}>
                <FolderOpen />
                {x.name} · r{x.revision} · {x.projectId.slice(0, 5)}
              </button>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
