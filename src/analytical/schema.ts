import { z } from 'zod'
import type { TraceStep } from '../trace'

export const models = ['M/M/1', 'M/M/c', 'M/D/1', 'M/G/1', 'M/M/1/K', 'M/M/c/K'] as const

export const quickSchema = z
  .object({
    model: z.enum(models),
    lambda: z.number().min(0).max(1e9),
    service: z.number().min(0.001).max(1e6),
    enteredRate: z.number().positive().optional(),
    sd: z.number().min(0).max(1e6),
    c: z.number().int().min(1).max(2048),
    K: z.number().int().min(1).max(100000),
    independent: z.boolean(),
    unit: z.enum(['veh', 'person']),
    origin: z.string().max(300),
  })
  .superRefine((x, ctx) => {
    if (!x.model.includes('/c') && x.c !== 1)
      ctx.addIssue({ code: 'custom', path: ['c'], message: 'SINGLE_SERVER' })
    if (x.model.endsWith('/K') && !x.independent && x.K < x.c)
      ctx.addIssue({ code: 'custom', path: ['K'], message: 'CAPACITY_LT_SERVERS' })
    if (x.independent && !x.model.includes('/c'))
      ctx.addIssue({ code: 'custom', path: ['independent'], message: 'SINGLE_SERVER' })
    if (x.lambda > 0 && x.lambda < 1e-9)
      ctx.addIssue({ code: 'custom', path: ['lambda'], message: 'RATE_TOO_SMALL' })
    if (x.enteredRate !== undefined && x.service !== 3600 / x.enteredRate)
      ctx.addIssue({ code: 'custom', path: ['service'], message: 'SERVICE_UNIT_CONFLICT' })
  })

export type QuickInput = z.infer<typeof quickSchema>
export type QuickQuantile = { p: number; N: number; Q: number }

export interface QuickResult {
  trace: TraceStep[]
  unit: QuickInput['unit']
  stable: boolean
  model: string
  lambda: number
  mu: number
  c: number
  capacity: number
  rho: number
  utilization: number | null
  throughput: number | null
  Wq: number | null
  W: number | null
  Lq: number | null
  L: number | null
  P0: number | null
  Pwait: number | null
  Pblock: number | null
  pn: number[]
  tail: number | null
  pq: number[]
  qTail: number | null
  quantiles: QuickQuantile[]
  scope: string
  assumptionTh: string
  assumptionEn: string
  warnings: string[]
  references: string[]
  recurrence?: { series: string; values: number[] }[]
}

export function exampleQuick(): QuickInput {
  return {
    model: 'M/M/1',
    lambda: 300,
    service: 8,
    sd: 0,
    c: 1,
    K: 5,
    independent: false,
    unit: 'veh',
    origin: 'A01 · Synthetic',
  }
}

function preset(
  id: string,
  th: string,
  en: string,
  lambda: number,
  c: number,
  mu: number,
  model: QuickInput['model'],
  unit: QuickInput['unit'] = 'veh',
) {
  const input: QuickInput = {
    ...exampleQuick(),
    lambda,
    c,
    service: 3600 / mu,
    enteredRate: mu,
    model,
    unit,
    origin: 'Legacy · ' + id + ' · unverified',
  }
  return { id, th, en, input }
}

export const presets = [
  preset('toll-manual', 'ด่านเก็บเงินสด', 'Cash toll', 350, 2, 240, 'M/M/c'),
  preset('toll-etc', 'ด่านอัตโนมัติ (ETC)', 'Electronic toll', 1200, 1, 1200, 'M/D/1'),
  preset('parking-entry-auto', 'ตู้รับบัตรอัตโนมัติ', 'Automatic ticket', 300, 1, 450, 'M/D/1'),
  preset('parking-entry-manual', 'ตู้รับบัตร (พนักงาน)', 'Ticket attendant', 250, 1, 360, 'M/M/1'),
  preset('parking-exit-manual', 'ตู้จ่ายเงิน (พนักงาน)', 'Exit cashier', 250, 1, 180, 'M/M/1'),
  preset('parking-exit-auto', 'ตู้คืนบัตรอัตโนมัติ', 'Automatic exit', 700, 1, 900, 'M/D/1'),
  preset('bank-teller', 'เคาน์เตอร์ธนาคาร', 'Bank teller', 30, 3, 20, 'M/M/c', 'person'),
  preset('coffee-shop', 'ร้านกาแฟ', 'Coffee shop', 60, 2, 40, 'M/M/c', 'person'),
]

// The original files hold arrays of scenarios, including cached results that must be discarded.
const legacyArray = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(250),
      model: z.string().regex(/^(?:MMk(?:\(c=[1-9]\d*\))?|MD1)$/),
      lambda: z.number().nonnegative(),
      mu: z.number().positive(),
      k: z.number().int().positive(),
      unitType: z.enum(['car', 'person']),
    }),
  )
  .min(1)
  .max(500)

export function legacy(data: unknown): { name: string; input: QuickInput }[] {
  return legacyArray.parse(data).map(({ name, model, lambda, mu, k, unitType }) => {
    if (model.startsWith('MMk(') && model !== 'MMk(c=' + k + ')') throw new Error('LEGACY_CONFLICT')
    const input = quickSchema.parse({
      ...exampleQuick(),
      model: model === 'MD1' ? 'M/D/1' : k === 1 ? 'M/M/1' : 'M/M/c',
      lambda,
      service: 3600 / mu,
      enteredRate: mu,
      c: k,
      unit: unitType === 'car' ? 'veh' : 'person',
      origin: 'Legacy · queueingScenarios · unverified',
    })
    return { name, input }
  })
}
