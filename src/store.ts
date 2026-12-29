import { openDB, type DBSchema } from 'idb'
import { parseProject, type Project } from './domain'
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
export async function persist(project: Project) {
  const db = await database()
  try {
    const tx = db.transaction(['projects', 'prefs'], 'readwrite')
    await Promise.all([
      tx.objectStore('projects').put(project, project.projectId),
      tx.objectStore('prefs').put(project.projectId, 'last'),
      tx.done,
    ])
  } finally {
    db.close()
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
export async function restore() {
  const old = localStorage.getItem('queueingScenarios')
  if (old && !localStorage.getItem('qa2.legacyBackup')) localStorage.setItem('qa2.legacyBackup', old)
  const { last } = await recent()
  return last ? parseProject(last) : undefined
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
