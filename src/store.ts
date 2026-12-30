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
// The expected revision is the last one this tab actually read or committed.
// Two tabs can both propose r+1. Compare the base, not the proposed number.
async function persist(project: Project, expected: number | undefined) {
  const db = await database()
  try {
    const tx = db.transaction(['projects', 'prefs'], 'readwrite')
    const projects = tx.objectStore('projects')
    const current = await projects.get(project.projectId)
    if (current?.revision !== expected || (current && project.revision < current.revision)) {
      await tx.done
      return false
    }
    // An explicit Save after browsing scenarios can remember the selection only.
    const value =
      current?.revision === project.revision ? { ...current, activeId: project.activeId } : project
    await Promise.all([
      projects.put(value, project.projectId),
      tx.objectStore('prefs').put(project.projectId, 'last'),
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
  return (project: Project) => {
    const result = tail.then(async () => {
      const saved = await persist(project, expected)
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
