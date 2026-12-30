import { useEffect, useEffectEvent } from 'react'
import { restore } from './store'
import { z } from 'zod'
import { projectSchema, type Project } from './domain'
import type { WizardProgress } from './guided/Wizard'

// Temporary form data belongs to this tab only. It must never be imported as a saved project.
const progress = z.object({
  draft: z.object({
    gate: z.string(),
    direction: z.enum(['เข้า', 'ออก']),
    start: z.string(),
    end: z.string(),
    input: z.enum(['total', 'table', 'times']),
    total: z.string(),
    table: z.string(),
    times: z.string(),
    sampleRows: z.object({ table: z.boolean(), times: z.boolean() }),
    zero: z.boolean(),
    pattern: z.enum(['even', 'group', 'unsure', '']),
    size: z.string(),
    gap: z.string(),
    lanes: z.int().min(1).max(4),
    service: z.string(),
    serviceUnit: z.enum(['seconds', 'hourly']),
    storage: z.string(),
    pitch: z.string(),
    initial: z.string(),
  }),
  page: z.int().min(0).max(4),
  highest: z.int().min(0).max(4),
  editing: z.boolean(),
  initialGate: z.string().optional(),
}) satisfies z.ZodType<WizardProgress>

const tabState = z.object({
  projectId: z.string().optional(),
  example: projectSchema.optional(),
  activeId: z.string().optional(),
  revision: z.number().optional(),
  view: z.enum(['des', 'quick', 'compare', 'report']),
  method: z.enum(['des', 'quick']).optional(),
  comparisonMethod: z.enum(['des', 'quick']).optional(),
  calculated: z.boolean(),
  manual: z.boolean(),
  form: z
    .object({
      entry: z.enum(['new', 'append', 'edit', 'example', 'recovered']),
      progress,
    })
    .optional(),
  held: progress.optional(),
})
export type TabState = z.infer<typeof tabState>
const key = 'qa2.reload.v1'

export function saveTab(state: TabState) {
  try {
    if (state.projectId || state.form || state.held) sessionStorage.setItem(key, JSON.stringify(state))
    else sessionStorage.removeItem(key)
  } catch {
    // Storage can be blocked or full. The last confirmed project remains in IndexedDB.
  }
}

export function takeReload(): TabState | undefined {
  try {
    const value = sessionStorage.getItem(key)
    if (!value) return
    sessionStorage.removeItem(key)
    // A new tab can inherit its opener's session storage. A normal visit starts at home.
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined
    if (navigation?.type === 'reload' || navigation?.type === 'back_forward')
      return tabState.parse(JSON.parse(value))
  } catch {
    // A damaged or unavailable tab state falls back to the normal welcome screen.
  }
}

interface Reload {
  project?: Project
  previous?: TabState
  temporary: boolean
  form?: TabState['form']
  held?: WizardProgress
  failed: boolean
}

async function loadTab(): Promise<Reload> {
  const previous = takeReload()
  let failed = false
  const saved = await restore(previous?.projectId).catch(() => {
    failed = true
    return undefined
  })
  // A save that finished during pagehide takes precedence over the temporary example.
  const temporary =
    !!previous?.example &&
    previous.example.projectId === previous.projectId &&
    previous.projectId !== saved?.projectId
  const project = temporary ? previous.example : saved
  const same = project && project.projectId === previous?.projectId
  let form = previous?.form
  if (form && (form.entry === 'edit' || form.entry === 'append')) {
    // Recover a draft separately if the project changed in another tab.
    if (
      !same ||
      project.revision !== previous.revision ||
      (previous.activeId && !project.scenarios.some((s) => s.id === previous.activeId))
    )
      form = { ...form, entry: 'recovered' }
  }
  return { project, previous: same ? previous : undefined, temporary, form, held: previous?.held, failed }
}

export function useTabReload(
  snapshot: () => TabState | undefined,
  ready: (tab: Reload) => void,
  stop: () => void,
) {
  const saveOnLeave = useEffectEvent(() => {
    const state = snapshot()
    if (state) saveTab(state)
  })
  const apply = useEffectEvent(ready)
  const cleanup = useEffectEvent(stop)
  useEffect(() => {
    let live = true
    const leave = () => saveOnLeave()
    window.addEventListener('pagehide', leave)
    loadTab().then((tab) => {
      if (live) apply(tab)
    })
    return () => {
      live = false
      window.removeEventListener('pagehide', leave)
      cleanup()
    }
  }, [])
}
