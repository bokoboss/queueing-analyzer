import { useId, useState } from 'react'
import { translate } from './ui'
import { display } from './trace'
import { serviceSeconds, serviceNumber, validService, type ServiceUnit } from './serviceRate'
import './service-input.css'

interface Props {
  value: string
  en: boolean
  label?: string
  error?: string
  required?: boolean
  onChange: (seconds: string) => void
  unit: ServiceUnit
  onUnitChange: (unit: ServiceUnit) => void
}
export function ServiceInput({ en, label, error, required, value, onChange, unit, onUnitChange }: Props) {
  const t = translate(en)
  const id = useId()
  const [draft, edit] = useState<{ unit: ServiceUnit; seconds: string; raw: string }>()
  const hourly = unit === 'hourly'
  const title = hourly
    ? t('อัตราระบายต่อช่อง', 'Service rate per lane')
    : (label ?? t('เวลาผ่านต่อคัน', 'Service time per vehicle'))
  const units = { seconds: t('วินาที/คัน', 's/vehicle'), hourly: t('คัน/ชั่วโมง', 'vehicles/h') }
  const entered = draft?.unit === unit && draft.seconds === value ? draft.raw : undefined
  const seconds = +value
  const valid = validService(seconds)
  const problem =
    (required || error || value) && !valid
      ? hourly
        ? seconds > 0 && seconds < 0.001
          ? t('ลดอัตราระบายเหลือไม่เกิน 3,600,000 คันต่อชั่วโมง', 'Enter at most 3,600,000 vehicles per hour')
          : seconds > 604800
            ? t('อัตราต่ำเกินไป ลองใช้ 0.006 คันต่อชั่วโมงขึ้นไป', 'Rate too low. Try 0.006 vehicles per hour or more.')
            : t(
                'กรอกอัตราระบายต่อช่องที่มากกว่า 0 เช่น 450 คันต่อชั่วโมง',
                'Enter a positive rate per lane, e.g. 450 vehicles per hour',
              )
        : seconds > 0
          ? t('ระบุเวลา 0.001 ถึง 604,800 วินาที เช่น 8', 'Enter 0.001 to 604,800 seconds, e.g. 8')
          : t('กรอกเวลาที่มากกว่า 0 เช่น 8 วินาทีต่อคัน', 'Enter a positive time, e.g. 8 seconds per vehicle')
      : error
  const text = entered ?? (value === '0' ? '0' : serviceNumber(seconds, unit))
  const equivalent = hourly
    ? display(seconds) + ' ' + t('วินาทีต่อคัน', 's per vehicle')
    : display(3600 / seconds) + ' ' + t('คัน/ชั่วโมงต่อช่อง', 'vehicles/h per lane')
  return (
    <div className="service-input">
      <label htmlFor={id}>{title}</label>
      <div className="service-entry">
        <input
          type="number"
          id={id}
          step="any"
          min="0"
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={!!problem}
          aria-describedby={id + '-hint'}
          placeholder={hourly ? '450' : '8'}
          value={text}
          onChange={(e) => {
            const raw = e.currentTarget.value
            const stored = serviceSeconds(raw, unit)
            edit({ unit, raw, seconds: stored })
            onChange(stored)
          }}
        />
        <select
          value={unit}
          aria-label={t('หน่วยอัตราระบายต่อช่อง', 'Service unit per lane')}
          onChange={(e) => onUnitChange(e.target.value as ServiceUnit)}
        >
          <option value="seconds">{units.seconds}</option>
          <option value="hourly">{units.hourly}</option>
        </select>
      </div>
      <small
        id={id + '-hint'}
        className={problem ? 'service-error' : ''}
        role={problem ? 'alert' : undefined}
      >
        {problem ||
          (valid
            ? t('เทียบได้กับ ', 'Equivalent to ') + equivalent
            : t(
                'ใช้ค่าของช่องเดียว เช่น 8 วินาที/คัน = 450 คัน/ชั่วโมง',
                'Per lane, e.g. 8 s/vehicle = 450 vehicles/h',
              ))}
      </small>
    </div>
  )
}

// Numeric adapter for the existing settings and per-lane/per-class overrides.
export function ServiceSetting({
  en,
  label,
  seconds,
  set,
  initialUnit = 'seconds',
}: {
  en: boolean
  label: string
  seconds: number
  set: (n: number, unit: ServiceUnit) => void
  initialUnit?: ServiceUnit
}) {
  const [unit, setUnit] = useState<ServiceUnit>(initialUnit)
  return (
    <ServiceInput
      en={en}
      value={Number.isFinite(seconds) ? String(seconds) : ''}
      label={label}
      required
      unit={unit}
      onUnitChange={setUnit}
      onChange={(text) => set(text === '' ? NaN : Number(text), unit)}
    />
  )
}
