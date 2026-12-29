import type { Project, Scenario } from '../domain'
import type { ServiceUnit } from '../serviceRate'
import { display } from '../trace'

// Keep the live project and its JSON exports within the version 2 project limit.
export const isFull = (project: Project) => project.scenarios.length >= 500

export function previewProject(project: Project, trial: Scenario): Project {
  return {
    ...project,
    activeId: trial.id,
    scenarios: isFull(project) ? [trial] : [...project.scenarios, trial],
  }
}

export function trialName(seconds: number, unit: ServiceUnit, en: boolean, guide?: Scenario['guide']) {
  const pattern = guide?.unsure
    ? (guide.mode === 'group' ? (en ? 'Groups' : 'มาเป็นกลุ่ม') : en ? 'Even' : 'มาสม่ำเสมอ') + ' · '
    : ''
  return (
    pattern +
    (unit === 'seconds'
      ? display(seconds) + (en ? ' s/vehicle' : ' วินาที/คัน')
      : display(3600 / seconds) + (en ? ' veh/h/lane' : ' คัน/ชั่วโมง/ช่อง'))
  )
}

// Refresh only the exact generated label. A user's custom name must survive edits.
export function refreshTrial(previous: Scenario, next: Scenario): Scenario {
  if (!previous.parentId || previous.id !== next.id || previous.name !== next.name) return next
  for (const en of [false, true]) {
    for (const unit of ['seconds', 'hourly'] as const) {
      if (previous.name !== trialName(previous.des.service.mean, unit, en, previous.guide)) continue
      const name =
        next.des.service.kind === 'constant'
          ? trialName(next.des.service.mean, next.guide?.unit ?? unit, en, next.guide)
          : en
            ? 'Alternative'
            : 'ทางเลือก'
      return { ...next, name }
    }
  }
  return next
}
