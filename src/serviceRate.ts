export type ServiceUnit = 'seconds' | 'hourly'

// DES stores seconds per vehicle. Unit changes affect the display only.
export function serviceSeconds(text: string, unit: ServiceUnit) {
  if (!text.trim()) return ''
  const value = Number(text)
  if (!(value > 0) || !Number.isFinite(value)) return '0'
  const seconds = unit === 'hourly' ? 3600 / value : value
  return Number.isFinite(seconds) ? String(seconds) : '0'
}

export function serviceNumber(seconds: number, unit: ServiceUnit) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const n = unit === 'hourly' ? 3600 / seconds : seconds
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : ''
}

export function validService(seconds: number) {
  return seconds >= 0.001 && seconds <= 604800
}
