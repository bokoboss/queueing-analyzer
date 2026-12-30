import { useEffect, useRef, useState } from 'react'
import { projectSchema, removeActiveScenario, type Project, type Scenario } from './domain'
import { deleteProject, projectWriter, restore, undoDeleteProject, type DeletedProject } from './store'
import { translate } from './ui'

export type Origin = 'change' | 'stored' | 'selection' | 'example'
type Deletion =
  | { kind: 'scenario'; project: Project; temporary: boolean }
  | { kind: 'project'; data: DeletedProject; localSelection?: string }

export function useProjectSession(
  en: boolean,
  note: (message: string) => void,
  resume: (q: Project, temporary?: boolean) => void,
  close: () => void,
  leaveProject: () => void,
) {
  const t = translate(en)
  // Keep a suggested project separate from the active one. The welcome page must never autosave.
  const [p, setProject] = useState<Project | null>(),
    [latest, setLatest] = useState<Pick<Project, 'name' | 'projectId'>>()
  const [saveError, saveFail] = useState(false)
  const [example, setExample] = useState<Project>()
  const [deleted, setDeleted] = useState<Deletion>()
  const [undoing, setUndoing] = useState(false)
  const lastValid = useRef<Scenario | undefined>(undefined)
  const restored = useRef<Project | undefined>(undefined)
  const writer = useRef<ReturnType<typeof projectWriter> | undefined>(undefined)
  const [conflict, setConflict] = useState<'prompt' | 'paused'>()
  const stored = p?.scenarios.find((x) => x.id === p.activeId)

  function dismissUndo() {
    setDeleted(undefined)
  }
  function activate(q: Project, origin: Origin) {
    if (origin === 'stored' || origin === 'example' || q.projectId !== p?.projectId) {
      writer.current = projectWriter(origin === 'stored' ? q.revision : undefined)
      setConflict(undefined)
      setExample(origin === 'example' ? q : undefined)
      if (origin === 'stored') saveFail(false)
    }
    if (origin !== 'change') restored.current = q
    if (origin !== 'selection') dismissUndo()
    setLatest(undefined)
    setProject(q)
  }
  function showWelcome(q?: Project) {
    setLatest(q && { name: q.name, projectId: q.projectId })
    setProject(null)
  }
  async function continueProject() {
    if (!latest) return
    // Re-read the named project in case another tab edited it while this page was open.
    setProject(undefined)
    try {
      const q = await restore(latest.projectId)
      if (q?.projectId === latest.projectId) resume(q)
      else showWelcome(q)
    } catch {
      saveFail(true)
      showWelcome()
    }
  }
  async function saveProject(q: Project, reason: 'auto' | 'manual' | 'example-deletion' = 'auto') {
    const write = writer.current
    if (!write) return
    if (conflict) {
      if (reason === 'manual') setConflict('prompt')
      return
    }
    try {
      const saved = await write(q, reason === 'example-deletion')
      if (write !== writer.current) return
      saveFail(false)
      if (!saved) {
        note('')
        setConflict('prompt')
      } else {
        setExample(undefined)
        if (reason === 'manual') {
          if (deleted?.kind === 'scenario' && deleted.temporary)
            setDeleted((current) => (current === deleted ? { ...deleted, temporary: false } : current))
          note(t('บันทึกในเครื่องแล้ว', 'Saved locally'))
        }
      }
      return saved
    } catch {
      if (write === writer.current) saveFail(true)
    }
  }
  useEffect(() => {
    if (!conflict) return
    const protect = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [conflict])
  useEffect(() => {
    if (!p) return
    if (restored.current !== p) dismissUndo()
    if (!projectSchema.safeParse(p).success) return
    lastValid.current = stored
    // Opening saved data and browsing scenarios are reads, not edits.
    if (restored.current === p) {
      restored.current = undefined
      return
    }
    void saveProject(p)
  }, [p])

  async function remove(kind: Deletion['kind'], target: Project) {
    const active = p?.projectId === target.projectId
    if (active && (conflict || p.revision !== target.revision || !projectSchema.safeParse(p).success))
      return false
    if (kind === 'scenario') {
      if (!active) return false
      const next = removeActiveScenario(p)
      const temporary = !!example
      const saved = await saveProject(next, temporary ? 'example-deletion' : 'auto')
      if (!saved) {
        // A conflicting write opens the conflict dialog instead of the confirmation.
        if (saved === false) close()
        return false
      }
      resume(next)
      setDeleted({ kind, project: p, temporary })
    } else {
      const data = await deleteProject(target)
      if (!data) return false
      if (active) {
        writer.current = undefined
        setExample(undefined)
        leaveProject()
      }
      if (active || !p) showWelcome(data.last)
      setDeleted({ kind, data, localSelection: active ? p.activeId : undefined })
    }
    close()
    return true
  }
  async function undo() {
    if (!deleted || undoing) return
    setUndoing(true)
    try {
      if (deleted.kind === 'scenario') {
        const before = deleted.project
        if (p?.projectId !== before.projectId || p.revision !== before.revision + 1) return
        const next = { ...before, revision: p.revision + 1 }
        if (deleted.temporary) {
          // Remove only the example created by this deletion. The same transaction
          // restores the previous Resume target or keeps a newer save in first place.
          const active = writer.current
          const removed = await deleteProject(p, true)
          if (active !== writer.current) return
          if (!removed) {
            setConflict('prompt')
            return
          }
        } else if (!(await saveProject(next))) return
        resume(next, deleted.temporary)
      } else {
        const restored = await undoDeleteProject(deleted.data)
        if (!restored) throw Error('PROJECT_ALREADY_EXISTS')
        // Restore this tab's view without replacing the saved selection for other tabs.
        if (deleted.localSelection !== undefined) resume({ ...restored, activeId: deleted.localSelection })
        else if (!p) showWelcome(await restore())
      }
      dismissUndo()
    } catch {
      saveFail(true)
    } finally {
      setUndoing(false)
    }
  }
  return {
    p,
    setProject,
    latest,
    stored,
    lastValid,
    example,
    activate,
    showWelcome,
    continueProject,
    saveError,
    saveFail,
    saveProject,
    conflict,
    setConflict,
    remove,
    undo,
    dismissUndo,
    undoing,
    deleted,
  }
}
