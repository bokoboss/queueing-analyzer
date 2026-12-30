import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X, ChevronLeft, ChevronRight } from 'lucide-react'
import { display } from './trace'

export type Translate = (th: string, en: string) => string
export const translate =
  (en: boolean): Translate =>
  (th, eng) =>
    en ? eng : th
export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      ref={ref}
    >
      <div className="dialog-head spread">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
export function Field({
  name,
  value,
  set,
  unit = '',
  type = 'text',
  min,
  disabled = false,
  error,
}: {
  name: string
  value: string | number
  set: (s: string) => void
  unit?: string
  type?: string
  min?: number
  disabled?: boolean
  error?: string
}) {
  const hint = useId()
  return (
    <label className="field">
      <span>{name}</span>
      <span className="input">
        <input
          type={type}
          min={min}
          step={type === 'number' ? 'any' : undefined}
          disabled={disabled}
          aria-label={name}
          aria-invalid={error || (type === 'number' && value === '') ? true : undefined}
          aria-describedby={error ? hint : undefined}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        {unit && <small>{unit}</small>}
      </span>
      {error && (
        <span className="warn" role="alert" id={hint}>
          {error}
        </span>
      )}
    </label>
  )
}
export function Num({
  name,
  value,
  set,
  unit = '',
  negative = false,
  error,
}: {
  name: string
  value: number
  set: (x: number) => void
  unit?: string
  negative?: boolean
  error?: string
}) {
  return (
    <Field
      name={name}
      type="number"
      min={negative ? undefined : 0}
      unit={unit}
      value={Number.isFinite(value) ? value : ''}
      error={error}
      set={(s) => set(s === '' ? NaN : Number(s))}
    />
  )
}
export function Select<T extends string>({
  name,
  value,
  set,
  items,
}: {
  name: string
  value: T
  set: (s: T) => void
  items: Record<T, string>
}) {
  return (
    <label className="field">
      <span>{name}</span>
      <select aria-label={name} value={value} onChange={(e) => set(e.target.value as T)}>
        {Object.keys(items).map((k) => (
          <option key={k} value={k}>
            {items[k as T]}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Table({
  head,
  rows,
  scrollHint,
}: {
  head: string[]
  rows: ReactNode[][]
  scrollHint?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const hint = useId()
  const [overflow, setOverflow] = useState(false)
  useEffect(() => {
    const el = container.current
    if (!scrollHint || !el) return
    const observer = new ResizeObserver(() => setOverflow(el.scrollWidth > el.clientWidth + 1))
    observer.observe(el)
    observer.observe(el.querySelector('table')!)
    return () => observer.disconnect()
  }, [scrollHint])
  return (
    <>
      {scrollHint && overflow && (
        <small id={hint} className="scroll-hint">
          <span aria-hidden="true">↔</span> {scrollHint}
        </small>
      )}
      <div
        ref={container}
        className="table-wrap"
        tabIndex={0}
        aria-describedby={scrollHint && overflow ? hint : undefined}
      >
        <table>
          <thead>
            <tr>
              {head.map((x, i) => (
                <th scope="col" key={i}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((x, j) => (
                  <td key={j}>{x == null ? '—' : typeof x === 'number' ? display(x) : x}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
export function Pages<T>({
  data,
  head,
  row,
  at,
}: {
  data: T[]
  head: string[]
  row: (r: T) => ReactNode[]
  at?: number
}) {
  const [index, set] = useState(0),
    size = 20,
    count = Math.ceil(data.length / size)
  useEffect(() => {
    if (at != null) set(Math.max(0, Math.floor(at / size)))
  }, [at])
  const page = Math.max(0, Math.min(index, count - 1))
  return (
    <>
      <Table head={head} rows={data.slice(page * size, (page + 1) * size).map(row)} />
      <div className="row pagination">
        <button aria-label="Previous" disabled={!page} onClick={() => set(page - 1)}>
          <ChevronLeft />
        </button>
        <small>
          {count ? page + 1 : 0} / {count} · {data.length.toLocaleString()}
        </small>
        <button aria-label="Next" disabled={page + 1 >= count} onClick={() => set(page + 1)}>
          <ChevronRight />
        </button>
      </div>
    </>
  )
}
export function Option({
  label,
  checked,
  set,
}: {
  label: string
  checked: boolean
  set: (v: boolean) => void
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  )
}
export function Warning({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="notice warn">
      {children}
    </p>
  )
}
