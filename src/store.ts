import { openDB, type DBSchema } from 'idb'
import { parseProject, type Project } from './domain'

// Preference storage can be blocked independently of the project database.
export function getPreference(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export function setPreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Keep language selection in memory and leave any legacy data intact.
  }
}
interface LocalDB extends DBSchema {
  projects: { key: string; value: Project }
  prefs: { key: string; value: string }
}
const database = () =>
  openDB<LocalDB>('qa2.projects', 1, {
    upgrade(db) {
      db.createObjectStore('projects')
      db.createObjectStore('prefs')
    },
  })

// Older databases remember only 'last'. Keep the order of previous saves when it changes.
function history(raw: string | undefined, last?: string) {
  let ids: string[] = []
  if (raw) {
    try {
      const value: unknown = JSON.parse(raw)
      if (Array.isArray(value)) ids = value.filter((id) => typeof id === 'string')
    } catch {
      // A damaged preference must not block saving a valid project.
    }
  }
  return last ? [last, ...ids.filter((id) => id !== last)] : ids
}

export interface DeletedProject {
  project: Project
  position: number
  last?: Project
}

// Saving a selection can keep the same revision. Only the first write caused by
// deleting a scenario in a temporary example may be removed by that scenario's Undo.
const exampleDeletionKey = (id: string) => 'exampleDeletion:' + id

export async function deleteProject(
  target: Project,
  undoExampleDeletion = false,
): Promise<DeletedProject | undefined> {
  const db = await database()
  try {
    const tx = db.transaction(['projects', 'prefs'], 'readwrite')
    const projects = tx.objectStore('projects')
    const prefs = tx.objectStore('prefs')
    const [project, current, raw, keys] = await Promise.all([
      projects.get(target.projectId),
      prefs.get('last'),
      prefs.get('history'),
      projects.getAllKeys(),
    ])
    const key = exampleDeletionKey(target.projectId)
    if (
      !project ||
      project.revision !== target.revision ||
      (undoExampleDeletion && (await prefs.get(key)) !== String(target.revision))
    ) {
      await tx.done
      return
    }
    // Append legacy projects without a recorded order and discard any stale preferences.
    const existing = new Set(keys)
    const ids = [...new Set([...history(raw, current), ...keys])].filter((id) => existing.has(id))
    const position = ids.indexOf(target.projectId)
    ids.splice(position, 1)
    await projects.delete(target.projectId)
    const last = ids.length ? await projects.get(ids[0]) : undefined
    await Promise.all([
      prefs.delete(key),
      prefs.put(JSON.stringify(ids), 'history'),
      last ? prefs.put(last.projectId, 'last') : prefs.delete('last'),
      tx.done,
    ])
    return { project, position, last }
  } finally {
    db.close()
  }
}

export async function undoDeleteProject(deletion: DeletedProject) {
  // Advance the revision so a tab left open before deletion still has to resolve a conflict.
  const q = { ...deletion.project, revision: deletion.project.revision + 1 }
  return (await persist(q, undefined, { undo: deletion })) ? q : undefined
}

// The expected revision is the last one this tab actually read or committed.
// Two tabs can both propose r+1. Compare the base, not the proposed number.
async function persist(
  project: Project,
  expected: number | undefined,
  { undo, exampleDeletion }: { undo?: DeletedProject; exampleDeletion?: boolean } = {},
) {
  const db = await database()
  try {
    const tx = db.transaction(['projects', 'prefs'], 'readwrite')
    const projects = tx.objectStore('projects')
    const prefs = tx.objectStore('prefs')
    const [current, last] = await Promise.all([projects.get(project.projectId), prefs.get('last')])
    if (current?.revision !== expected || (current && project.revision < current.revision)) {
      await tx.done
      return false
    }
    // An explicit Save after browsing scenarios can remember the selection only.
    const value =
      current?.revision === project.revision ? { ...current, activeId: project.activeId } : project
    if (last !== project.projectId) {
      const ids = history(await prefs.get('history'), last).filter((id) => id !== project.projectId)
      let position = undo?.position ?? 0
      if (undo && position === 0 && last) {
        // Keep a more recent save from another tab ahead of the restored project.
        const latest = await projects.get(last)
        if (
          last !== undo.last?.projectId ||
          latest?.revision !== undo.last.revision ||
          latest?.activeId !== undo.last.activeId
        )
          position = 1
      }
      ids.splice(position, 0, project.projectId)
      await Promise.all([prefs.put(JSON.stringify(ids), 'history'), prefs.put(ids[0], 'last')])
    }
    const key = exampleDeletionKey(project.projectId)
    const mark = exampleDeletion && !current
    await Promise.all([
      mark ? prefs.put(String(project.revision), key) : prefs.delete(key),
      projects.put(value, project.projectId),
      tx.done,
    ])
    return true
  } finally {
    db.close()
  }
}

// Each open project has its own queue. A fast edit can arrive before the last save
// finishes, and invalid intermediate edits can skip several revision numbers.
export function projectWriter(expected?: number) {
  let tail = Promise.resolve()
  return (project: Project, exampleDeletion = false) => {
    const result = tail.then(async () => {
      const saved = await persist(project, expected, { exampleDeletion })
      if (saved) expected = project.revision
      return saved
    })
    tail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
}
export async function recent() {
  const db = await database()
  try {
    const t = db.transaction(['projects', 'prefs'], 'readonly')
    const [id, all] = await Promise.all([
      t.objectStore('prefs').get('last'),
      t.objectStore('projects').getAll(),
    ])
    return { last: all.find((p) => p.projectId === id), all }
  } finally {
    db.close()
  }
}
export async function restore(projectId?: string) {
  const old = getPreference('queueingScenarios')
  if (old && !getPreference('qa2.legacyBackup')) setPreference('qa2.legacyBackup', old)
  const db = await database()
  try {
    // An existing tab may be editing a different project from the last one saved in this browser.
    const tx = db.transaction(['projects', 'prefs'], 'readonly')
    const projects = tx.objectStore('projects')
    if (projectId) {
      const current = await projects.get(projectId)
      if (current) return parseProject(current)
    }
    const id = await tx.objectStore('prefs').get('last')
    const last = id && (await projects.get(id))
    return last ? parseProject(last) : undefined
  } finally {
    db.close()
  }
}
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}
export function jsonBackup(p: Project) {
  saveBlob(
    new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }),
    'Queueing-project-r' + p.revision + '.json',
  )
}
