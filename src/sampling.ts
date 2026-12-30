import { defaultRandomRuns, desSchema, type DesInput } from './des'
import { stochastic } from './des/random'
import type { Scenario } from './domain'

// Only interactive edits receive defaults. Loading or replaying a project uses its recorded count.
export function editSimulation(s: Scenario, patch: Partial<DesInput>): Scenario {
  const des = { ...s.des, ...patch }
  if ('replications' in patch) return { ...s, des, autoReplications: false }
  const automatic = s.autoReplications ?? (s.des.replications === 1 && !stochastic(s.des))
  if (!automatic) return { ...s, des, autoReplications: false }
  // Partial edits (an empty rate, or a profile waiting for its table) may be invalid.
  const check = desSchema.safeParse({ ...des, replications: 1 })
  if (check.success) {
    des.replications = stochastic(check.data)
      ? Math.min(des.maxRuns, Math.max(des.minRuns, defaultRandomRuns))
      : 1
  }
  return { ...s, des, autoReplications: true }
}
