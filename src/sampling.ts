import { defaultRandomRuns, desSchema, type DesInput } from './des'
import { stochastic } from './des/random'
import type { Scenario } from './domain'

function automatic(s: Scenario) {
  return s.autoReplications ?? (s.des.replications === 1 && !stochastic(s.des))
}

function defaultRuns(des: DesInput) {
  return stochastic(des) ? Math.min(des.maxRuns, Math.max(des.minRuns, defaultRandomRuns)) : 1
}

// Only interactive edits receive defaults. Loading or replaying a project uses its recorded count.
export function editSimulation(s: Scenario, patch: Partial<DesInput>): Scenario {
  const des = { ...s.des, ...patch }
  if ('replications' in patch || !automatic(s)) return { ...s, des, autoReplications: false }
  // Partial edits (an empty rate, or a profile waiting for its table) may be invalid.
  const check = desSchema.safeParse({ ...des, replications: 1 })
  if (check.success) des.replications = defaultRuns(check.data)
  return { ...s, des, autoReplications: true }
}

export function editRawSimulation(s: Scenario, json: string): Scenario {
  const input = JSON.parse(json)
  const wasAutomatic = automatic(s)
  // The editor pre-fills the current count. Recompute an unchanged automatic value
  // against the new limits, even when the previous count would exceed the new ceiling.
  if (wasAutomatic && input?.replications === s.des.replications) delete input.replications
  const des = desSchema.parse(input)
  const autoReplications = !('replications' in input)
  if (autoReplications) des.replications = defaultRuns(des)
  if (autoReplications === wasAutomatic && JSON.stringify(des) === JSON.stringify(s.des)) return s
  return { ...s, des, autoReplications }
}
