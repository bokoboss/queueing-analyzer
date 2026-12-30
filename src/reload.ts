import { z } from 'zod'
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
}) satisfies z.ZodType<WizardProgress>

const tabState = z.object({
  projectId: z.string().optional(),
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
    if (state.projectId || state.form) sessionStorage.setItem(key, JSON.stringify(state))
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
