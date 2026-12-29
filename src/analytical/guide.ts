import type { Translate } from '../ui'
import type { QuickInput } from './schema'

type Model = QuickInput['model']

export function modelLabels(t: Translate): Record<Model, string> {
  return {
    'M/M/1': t('1 ช่อง · เวลาผันแปร', 'Single · variable'),
    'M/M/c': t('หลายช่อง · เวลาผันแปร', 'Multi · variable'),
    'M/D/1': t('1 ช่อง · เวลาคงที่', 'Single · fixed'),
    'M/G/1': t('1 ช่อง · ระบุความผันแปร', 'Single · known SD'),
    'M/M/1/K': t('1 ช่อง · เต็มแล้วปิดรับ', 'Single · limited'),
    'M/M/c/K': t('หลายช่อง · เต็มแล้วปิดรับ', 'Multi · limited'),
  }
}

export interface Answers {
  arrivals: '' | 'random' | 'pattern' | 'unknown'
  c: number
  routing: 'shared' | 'split' | 'other'
  time: '' | 'random' | 'fixed' | 'measured'
  sd: number
  admission: '' | 'unlimited' | 'reject'
  K: number
}

const validCount = (n: number, max: number) => Number.isInteger(n) && n > 0 && n <= max

// The last step returns only model-specific fields. Demand, service and the
// original hourly rate stay unchanged until the user confirms a new model.
export function recommend(a: Answers) {
  if (!a.arrivals) return { missing: 'arrivals' } as const
  if (a.arrivals !== 'random') return { unsupported: a.arrivals } as const
  if (!validCount(a.c, 2048)) return { missing: 'c' } as const
  const multi = a.c > 1
  if (multi && a.routing === 'other') return { unsupported: 'routing' } as const
  if (!a.time) return { missing: 'time' } as const
  if (multi && a.time !== 'random') return { unsupported: 'multi' } as const
  if (a.time === 'measured' && !(a.sd > 0 && a.sd <= 1e6)) return { missing: 'sd' } as const
  if (!a.admission) return { missing: 'admission' } as const
  const independent = multi && a.routing === 'split'
  const loss = a.admission === 'reject'
  if (loss && a.time !== 'random') return { unsupported: 'loss' } as const
  if (loss && (!validCount(a.K, 100000) || (!independent && a.K < a.c))) return { missing: 'K' } as const
  const model: Model = loss
    ? multi
      ? 'M/M/c/K'
      : 'M/M/1/K'
    : multi
      ? 'M/M/c'
      : a.time === 'fixed'
        ? 'M/D/1'
        : a.time === 'measured'
          ? 'M/G/1'
          : 'M/M/1'
  return {
    patch: {
      model,
      c: a.c,
      independent,
      sd: a.time === 'measured' ? a.sd : 0,
      K: validCount(a.K, 100000) ? a.K : 5,
    },
  } as const
}

export function serviceInput(value: number, hourly: boolean): Pick<QuickInput, 'service' | 'enteredRate'> {
  if (!hourly || value <= 0) return { service: value, enteredRate: undefined }
  if (!Number.isFinite(3600 / value)) return { service: -1, enteredRate: undefined }
  return { service: 3600 / value, enteredRate: value }
}

export function serviceRate(x: Pick<QuickInput, 'service' | 'enteredRate'>) {
  return x.enteredRate ?? 3600 / x.service
}
