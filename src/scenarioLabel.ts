import type { ComparisonRow, Scenario } from './domain'
import { display } from './trace'

// The stored case names are part of the version 2 project format and input hash.
const gateNames = new Map([
  ['G08', ['กรณีฐาน', 'Baseline']],
  ['G06', ['ทางเลือกที่ 1', 'Alternative 1']],
  ['G04', ['ทางเลือกที่ 2', 'Alternative 2']],
  ['G03', ['ทางเลือกที่ 3', 'Alternative 3']],
])

export const importedSourcePrefix = 'Imported demand · other parameters from '

export function usesGateTemplate(s: Scenario) {
  const source = 'Synthetic · G series'
  return (
    (s.sourceType === 'synthetic' && s.source === source) ||
    (s.sourceType === 'user' && !!s.demandImport && s.source === importedSourcePrefix + source)
  )
}

export function scenarioLabel(s: Scenario, en = false) {
  const names = usesGateTemplate(s) && gateNames.get(s.name)
  if (!names) return s.name
  const role = names[en ? 1 : 0]
  const { service, classes, laneSpecs } = s.des
  if (
    s.mode !== 'des' ||
    service.kind !== 'constant' ||
    !(service.mean > 0) ||
    classes.some((c) => c.service) ||
    laneSpecs.some((l) => l.service || Object.keys(l.byClass ?? {}).length)
  ) {
    return role
  }
  return (
    role +
    (en ? ' — ' + display(service.mean) + ' s/vehicle' : ' — บริการ ' + display(service.mean) + ' วินาที/คัน')
  )
}

export function rowLabel(row: Pick<ComparisonRow, 'name' | 'scenario'>, en = false) {
  return row.name === row.scenario.name ? scenarioLabel(row.scenario, en) : row.name
}
