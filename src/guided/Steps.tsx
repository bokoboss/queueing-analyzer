import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import {
  ArrowRightToLine,
  ArrowLeftFromLine,
  Clock3,
  CarFront,
  FileSpreadsheet,
  ListOrdered,
  Check,
  CircleAlert,
  Info,
  Timer,
  MapPin,
  Ruler,
  Pencil,
  TrafficCone,
  HelpCircle,
} from 'lucide-react'
import {
  type Draft,
  type Issues,
  type Demand,
  clock,
  fmt,
  readTime,
  range,
  period,
  span,
  exampleRows,
  describe,
  patternNeeded,
  groupValues,
  usesSampleRows,
  decimalValid,
} from './model'
import gateArt from '../gate-example.svg'
import { ServiceInput } from '../ServiceInput'
import { translate } from '../ui'

export function labels(en: boolean) {
  return en
    ? ['Gate and time', 'Vehicle count', 'Arrival pattern', 'Lanes and space', 'Review']
    : ['จุดและเวลา', 'จำนวนรถ', 'จังหวะที่รถมา', 'ช่องทางและพื้นที่', 'ตรวจข้อมูล']
}
function inputLabels(en: boolean) {
  return en
    ? { total: 'Total', table: 'Intervals', times: 'Timestamps' }
    : { total: 'ยอดรวม', table: 'ตารางรายช่วง', times: 'เวลารายคัน' }
}
function lines(d: Draft, en: boolean, v?: Demand) {
  const t = translate(en)
  const patternLabels = en
    ? { even: 'Evenly spaced', group: 'In groups', unsure: 'Compare three patterns', '': 'Select a pattern' }
    : { even: 'มาสม่ำเสมอ', group: 'มาเป็นกลุ่ม', unsure: 'เทียบสามจังหวะ', '': 'ยังไม่ได้เลือก' }
  const inbound = d.direction === 'เข้า'
  const hourly = d.serviceUnit === 'hourly'
  const service = +d.service > 0 ? fmt(hourly ? 3600 / +d.service : +d.service) : '…'
  const perLane = hourly ? t(' คัน/ชม. ต่อช่อง', ' veh/h per lane') : t(' วินาที/คัน', ' s/veh')
  const count = v
    ? fmt(v.count) +
      t(' คัน', v.count === 1 ? ' vehicle' : ' vehicles') +
      (v.parts.length > 1
        ? t(' ใน ' + v.parts.length + ' ช่วง', ' across ' + v.parts.length + ' intervals')
        : '')
    : t('ตรวจยอดรถ', 'Review the count')
  return [
    d.gate.trim() + ' · ' + t('ขา' + d.direction, inbound ? 'Entry' : 'Exit') + ' · ' + range(d, en),
    count,
    !v
      ? t('ตรวจยอดรถ', 'Review the count')
      : v.times
        ? t('ใช้เวลารายคัน', 'Recorded arrival times')
        : !patternNeeded(v)
          ? describe(d, v, 'even', en)
          : patternLabels[d.pattern],
    d.lanes +
      t(' ช่อง · ', d.lanes === 1 ? ' lane · ' : ' lanes · ') +
      service +
      perLane +
      ' · ' +
      (d.storage || '…') +
      t(' ม.', ' m'),
  ]
}
export function ErrorText({ children, id }: { children?: string; id?: string }) {
  return children ? (
    <p id={id} className="entry-error" role="alert">
      <CircleAlert />
      {children}
    </p>
  ) : null
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="entry-note">
      <Info aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}
function Field({
  label,
  unit,
  hint,
  error,
  onChange,
  value,
  placeholder,
  time = false,
  text = false,
  whole = false,
  id: name,
}: {
  label: string
  unit?: string
  hint?: string
  error?: string
  onChange: (s: string) => void
  value: string
  placeholder?: string
  time?: boolean
  text?: boolean
  whole?: boolean
  id: string
}) {
  const id = name + useId()
  const desc = [unit ? id + '-unit' : '', hint ? id + '-hint' : '', error ? id + '-error' : '']
    .filter(Boolean)
    .join(' ')
  return (
    <div className="entry-field">
      <label htmlFor={id}>{label}</label>
      <div className={'box' + (error ? ' bad' : '')}>
        {time && <Clock3 aria-hidden="true" />}
        <input
          id={id}
          type="text"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          inputMode={text || time ? 'text' : whole ? 'numeric' : 'decimal'}
          maxLength={text ? 256 : time ? 5 : 14}
          aria-invalid={!!error}
          aria-describedby={desc || undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (time && Number.isFinite(readTime(value))) {
              const normalized = clock(readTime(value), false)
              if (normalized !== value) onChange(normalized)
            }
          }}
        />
        {unit && <span id={id + '-unit'}>{unit}</span>}
      </div>
      {hint && <small id={id + '-hint'}>{hint}</small>}
      <ErrorText id={id + '-error'}>{error}</ErrorText>
    </div>
  )
}
type Props = { en: boolean; d: Draft; update: (patch: Partial<Draft>) => void; errors: Issues }
function Options<T extends string | number>({
  label,
  options,
  value,
  change,
  stack = false,
  error,
}: {
  label: string
  options: readonly { id: T; name: string; icon?: ReactNode; detail?: string }[]
  value: T
  change: (val: T) => void
  stack?: boolean
  error?: string
}) {
  const id = useId()
  return (
    <fieldset className={stack ? 'stacked' : 'choices'} aria-describedby={error ? id + '-error' : undefined}>
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <label className={value === o.id ? 'selected' : ''} key={o.id}>
            <input
              type="radio"
              name={id}
              value={o.id}
              checked={value === o.id}
              onChange={() => change(o.id)}
            />
            {o.icon}
            <span>
              {o.name}
              {o.detail && <small>{o.detail}</small>}
            </span>
            {stack && <i aria-hidden="true">{value === o.id && <Check />}</i>}
          </label>
        ))}
      </div>
      <ErrorText id={id + '-error'}>{error}</ErrorText>
    </fieldset>
  )
}
function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="entry-intro">
      <h1 tabIndex={-1}>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  )
}

export function Site({ d, update, errors, en }: Props) {
  const t = translate(en),
    len = period(d)
  return (
    <>
      <Heading title={t('อยากตรวจแถวรถที่จุดไหน', 'Which gate are you checking?')}>
        {t(
          'ระบุประตูและเวลาที่นับรถ เพื่อดูว่าแถวยาวกี่เมตรและล้นพื้นที่นานแค่ไหน',
          'Enter the gate and counting period to see how far the queue extends and how long it exceeds the available space.',
        )}
      </Heading>
      <div className="cols">
        <Field
          id="gate"
          label={t('ชื่อจุดที่ตรวจ', 'Gate name')}
          value={d.gate}
          placeholder={t('เช่น ประตู A', 'e.g. Gate A')}
          text
          onChange={(gate) => update({ gate, zero: false })}
          error={errors.gate}
        />
        <Options<Draft['direction']>
          label={t('ทิศทาง', 'Direction')}
          options={[
            { id: 'เข้า', name: t('ขาเข้า', 'Entry'), icon: <ArrowRightToLine /> },
            { id: 'ออก', name: t('ขาออก', 'Exit'), icon: <ArrowLeftFromLine /> },
          ]}
          value={d.direction}
          change={(direction) => update({ direction, zero: false })}
        />
      </div>
      <div className="cols time">
        <Field
          id="start"
          label={t('เวลาเริ่ม', 'Start time')}
          value={d.start}
          time
          placeholder="07:00"
          onChange={(start) => update({ start, zero: false })}
          error={errors.start}
        />
        <Field
          id="end"
          label={t('เวลาสิ้นสุด', 'End time')}
          value={d.end}
          time
          placeholder="08:00"
          onChange={(end) => update({ end, zero: false })}
          error={errors.end}
        />
      </div>
      <div className="time-hint" aria-live="polite">
        <Clock3 />
        {len
          ? t('รวม ', 'Total ') +
            span(len, en) +
            (readTime(d.end) < readTime(d.start) ? t(' · สิ้นสุดวันถัดไป', ' · ends the next day') : '')
          : t('ใส่เวลาแบบ 24 ชั่วโมง เช่น 07:00 ถึง 08:00', 'Use a 24-hour clock, for example 07:00 to 08:00.')}
      </div>
    </>
  )
}
export function Cars({ d, update, errors, en, v, failure }: Props & { v?: Demand; failure?: string }) {
  const t = translate(en),
    actual = d.input === 'times',
    names = inputLabels(en)
  const trouble = errors[d.input] || (d[d.input] ? failure : '')
  const example = exampleRows(d, en)
  const pasteId = useId()
  const fromSample = usesSampleRows(d)
  const enterRows = (text: string, exampleData = false) =>
    update({ [d.input]: text, zero: false, sampleRows: { ...d.sampleRows, [d.input]: exampleData } })
  const duration = span(period(d), en)
  return (
    <>
      <Heading
        title={t(
          'มีข้อมูลรถขา' + d.direction + 'แบบไหน',
          d.direction === 'เข้า' ? 'What entry data do you have?' : 'What exit data do you have?',
        )}
      >
        {d.gate} · {range(d, en)}{' '}
        {t('นับเฉพาะรถที่มาถึงจุดนี้ในช่วงที่เลือก', 'Count vehicles arriving at this gate during this period.')}
      </Heading>
      <Options<Draft['input']>
        label={t('ข้อมูลที่มี', 'Available data')}
        value={d.input}
        change={(input) => update({ input, zero: false })}
        options={[
          { id: 'total', name: names.total, icon: <CarFront /> },
          { id: 'table', name: names.table, icon: <FileSpreadsheet /> },
          { id: 'times', name: names.times, icon: <ListOrdered /> },
        ]}
      />
      {d.input === 'total' ? (
        <Field
          id="total"
          label={t('จำนวนรถทั้งหมดใน ', 'Total vehicles in ') + duration}
          unit={t('คัน', 'vehicles')}
          value={d.total}
          whole
          placeholder={t('เช่น 300', 'e.g. 300')}
          error={errors.total}
          onChange={(total) => update({ total, zero: false })}
          hint={t(
            'กรอกยอดที่นับได้จริง ไม่ต้องแปลงเป็นคันต่อชั่วโมง',
            'Enter the count. We calculate the hourly rate for you.',
          )}
        />
      ) : (
        <div className="entry-field">
          <div className="line">
            <label htmlFor={pasteId}>
              {actual
                ? t('เวลามาถึง คันละหนึ่งบรรทัด', 'One arrival time per row')
                : t('วาง 3 คอลัมน์จาก Excel', 'Paste three columns from Excel')}
            </label>
            {!d[d.input] && (
              <button type="button" className="link" onClick={() => enterRows(example, true)}>
                {t('ใส่ตัวอย่าง', 'Use sample')}
              </button>
            )}
            {fromSample && (
              <button type="button" className="link" onClick={() => enterRows('')}>
                {t('ล้างตัวอย่าง', 'Clear sample')}
              </button>
            )}
          </div>
          <textarea
            id={pasteId}
            rows={5}
            spellCheck={false}
            value={d[d.input]}
            placeholder={example}
            onChange={(e) => enterRows(e.target.value, fromSample && !!e.target.value)}
            aria-describedby={pasteId + '-note' + (trouble ? ' ' + pasteId + '-error' : '')}
            aria-invalid={!!trouble}
          />
          <small id={pasteId + '-note'}>
            {fromSample
              ? t('ใช้ข้อมูลตัวอย่างอยู่ ล้างตัวอย่างก่อนวางข้อมูลของคุณ', 'Clear the sample before pasting your own data.')
              : actual
                ? t(
                    'ใช้เวลา 24 ชั่วโมง เช่น 07:00:05 เรียงจากเวลาที่มาถึงก่อน',
                    'Use 24-hour times such as 07:00:05, earliest first.',
                  )
                : t(
                    'เริ่ม · สิ้นสุด · จำนวนรถในช่วง ใช้แท็บหรือจุลภาคคั่น ใส่หัวตารางหรือเว้นไว้ก็ได้',
                    'Start · End · Count. Separate columns with tabs or commas. The header is optional.',
                  )}
          </small>
          <ErrorText id={pasteId + '-error'}>{trouble}</ErrorText>
        </div>
      )}
      {v &&
        (v.count === 0 ? (
          <div>
            <label className="confirm">
              <input
                type="checkbox"
                checked={d.zero}
                aria-invalid={!!errors.zero}
                aria-describedby={errors.zero ? pasteId + '-zero' : undefined}
                onChange={(e) => update({ zero: e.target.checked })}
              />
              {t('ยืนยันว่าไม่มีรถมาเพิ่มในช่วงนี้', 'I confirm that no vehicles arrived in this period.')}
            </label>
            <ErrorText id={pasteId + '-zero'}>{errors.zero}</ErrorText>
          </div>
        ) : (
          <div role="status">
            <Notice>
              <b>
                {fmt(v.count)}
                {t(' คันใน ', v.count === 1 ? ' vehicle in ' : ' vehicles in ')}
                {duration}
              </b>{' '}
              · {t('เฉลี่ย ', 'Average ')}
              {fmt((v.count * 3600) / period(d))}
              {t(' คัน/ชั่วโมง', ' veh/h')}
              {v.parts.length > 1
                ? t(' จาก ' + v.parts.length + ' ช่วง', ' across ' + v.parts.length + ' intervals')
                : ''}
            </Notice>
          </div>
        ))}
    </>
  )
}
export function Rhythm({ d, update, errors, v, en }: Props & { v: Demand }) {
  const t = translate(en)
  return (
    <>
      <Heading title={t('รถมาถึงประตูแบบไหน', 'How do vehicles arrive?')}>
        {t(
          'ยอดรวม ' + fmt(v.count) + ' คันเท่ากัน แต่ถ้ามาพร้อมกันหลายคัน แถวอาจยาวขึ้น',
          'The same ' + fmt(v.count) + ' vehicles may need a longer queue if they arrive in groups.',
        )}
      </Heading>
      <Options<Draft['pattern']>
        label={t('เลือกแบบที่ใกล้กับช่วงที่สังเกต', 'Choose the closest match')}
        stack
        value={d.pattern}
        change={(pattern) => update({ pattern })}
        error={errors.pattern}
        options={[
          {
            id: 'even',
            name: t('มาสม่ำเสมอ', 'Evenly spaced'),
            detail:
              v.parts.length > 1
                ? t('รถทยอยมา ห่างเท่า ๆ กันในแต่ละช่วง', 'Equal gaps between vehicles in each interval')
                : t(
                    'ทยอยมาทีละคัน ทุก ' + fmt(period(d) / v.count) + ' วินาที',
                    'One vehicle every ' + fmt(period(d) / v.count) + ' seconds',
                  ),
            icon: <CarFront />,
          },
          {
            id: 'group',
            name: t('มาเป็นกลุ่ม', 'In groups'),
            detail: t(
              'เช่น มาทีละหลายคันหลังไฟเขียว แล้วเว้นช่วง',
              'Several vehicles arrive together after a green light, then a pause',
            ),
            icon: <TrafficCone />,
          },
          {
            id: 'unsure',
            name: t('ยังไม่แน่ใจ', 'Not sure'),
            detail: t(
              'เทียบแบบสม่ำเสมอ แบบกลุ่ม และแบบสุ่ม โดยคงยอดรถเดิม',
              'Compare even, grouped and random arrivals with the same counts',
            ),
            icon: <HelpCircle />,
          },
        ]}
      />
      {d.pattern === 'group' && (
        <>
          <div className="cols">
            <Field
              id="size"
              label={t('กลุ่มละกี่คัน', 'Vehicles per group')}
              unit={t('คัน', 'vehicles')}
              whole
              value={d.size}
              onChange={(size) => update({ size })}
              error={errors.size}
            />
            <Field
              id="gap"
              label={t('รถในกลุ่มมาห่างกัน', 'Gap within a group')}
              unit={t('วินาที', 's')}
              value={d.gap}
              onChange={(gap) => update({ gap })}
              error={errors.gap}
            />
          </div>
          <small>
            {t(
              'แก้ค่าตัวอย่างได้ ระบบเว้นช่วงระหว่างกลุ่มให้ได้ยอดเดิม กลุ่มสุดท้ายอาจเล็กกว่า',
              'Adjust the example values to match your observations. The last group may be smaller to keep the total unchanged.',
            )}
          </small>
        </>
      )}
      {d.pattern === 'unsure' && (
        <Notice>
          {t(
            'แบบกลุ่มจะลองให้มาไม่เกิน 10 คันต่อกลุ่ม ห่างกัน ',
            'We will compare evenly spaced arrivals with groups of up to 10 vehicles, ',
          )}
          {fmt(groupValues(d, v).gap)}
          {t(
            ' วินาที ส่วนแบบสุ่มจะสุ่มเวลาเข้าภายในแต่ละช่วง แถวจริงอาจยาวกว่าทั้งสองตัวอย่าง',
            ' s apart. Random arrival times keep each interval’s count. Actual queues may exceed both examples.',
          )}
        </Notice>
      )}
    </>
  )
}
export function Gate({ d, update, errors, en }: Props) {
  const t = translate(en)
  const startingQueue = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    if (errors.initial && startingQueue.current) startingQueue.current.open = true
  }, [errors.initial])
  const capacity =
    decimalValid(d.pitch, 1000) && decimalValid(d.storage, 100000, true)
      ? Math.floor(Math.round(+d.storage * 1000) / Math.round(+d.pitch * 1000))
      : null
  const hourly = d.serviceUnit === 'hourly'
  return (
    <>
      <Heading title={t('รถผ่านได้เร็วแค่ไหน', 'How fast do vehicles get through?')}>
        {d.lanes === 1
          ? t('ใช้ข้อมูลตอนรถต่อแถว และระยะที่รถจอดรอได้', 'Use measurements taken while vehicles are queuing.')
          : t(
              'ใช้เวลาและพื้นที่เท่ากันทุกช่อง รถจะเลือกแถวที่สั้นที่สุด',
              'Lanes have the same service time and space. Vehicles join the shortest queue.',
            )}
      </Heading>
      <div className="cols">
        <Options<number>
          value={d.lanes}
          options={[1, 2, 3, 4].map((id) => ({ id, name: String(id) }))}
          label={t('เปิดพร้อมกันกี่ช่อง', 'Open lanes')}
          change={(lanes) => update({ lanes })}
          error={errors.lanes}
        />
        <ServiceInput
          en={en}
          value={d.service}
          unit={d.serviceUnit}
          onChange={(service) => update({ service })}
          onUnitChange={(serviceUnit) => update({ serviceUnit })}
          error={errors.service}
        />
      </div>
      <small className="help">
        <Timer />
        {hourly
          ? t(
              'ใช้จำนวนรถที่หนึ่งช่องระบายได้ในหนึ่งชั่วโมงตอนมีรถรอ เช่น ผ่าน 75 คันใน 10 นาที เท่ากับ 450 คันต่อชั่วโมง',
              'Use one busy lane. If 75 vehicles pass in 10 minutes, enter 450 vehicles per hour.',
            )
          : t(
              'ตอนมีรถรอ จับเวลาจากคันหนึ่งผ่านไม้กั้นจนถึงคันถัดไปผ่านช่องเดียวกัน',
              'While vehicles are waiting, time the gap between two vehicles passing the same barrier.',
            )}
      </small>
      <div className="cols">
        <Field
          id="storage"
          label={t('ระยะที่รถรอได้ต่อช่อง', 'Queue space per lane')}
          value={d.storage}
          placeholder={t('เช่น 30', 'e.g. 30')}
          unit={t('เมตร', 'm')}
          error={errors.storage}
          onChange={(storage) => update({ storage })}
          hint={t('วัดจากจุดหยุดถึงแนวที่ห้ามล้ำ', 'Measure from the stop line to the limit of the waiting area.')}
        />
        <Field
          id="pitch"
          label={t('ระยะต่อคันรวมช่องว่าง', 'Vehicle length plus gap')}
          value={d.pitch}
          unit={t('เมตร', 'm')}
          error={errors.pitch}
          onChange={(pitch) => update({ pitch })}
          hint={t('เริ่มที่ 6 เมตร เป็นค่าประมาณ แก้ได้', 'The 6 m estimate is editable.')}
        />
      </div>
      {capacity !== null && (
        <div className="time-hint" role="status">
          <Ruler />
          {t('พื้นที่ต่อช่องจุได้ ', 'Each lane fits ')}
          {fmt(capacity)}
          {t(
            ' คัน รวมคันที่กำลังผ่าน',
            capacity === 1
              ? ' vehicle including the one at the barrier.'
              : ' vehicles including the one at the barrier.',
          )}
        </div>
      )}
      <details className="disclosure" ref={startingQueue}>
        <summary>
          {t('รถที่รออยู่ก่อนเริ่ม', 'Already waiting at the start')}{' '}
          <span>
            {d.initial || '…'} {t('คัน', +d.initial === 1 ? 'vehicle' : 'vehicles')}
          </span>
        </summary>
        <Field
          id="initial"
          label={t('รถที่รออยู่แล้ว รวมทุกช่อง', 'Vehicles waiting across all lanes')}
          value={d.initial}
          unit={t('คัน', 'vehicles')}
          whole
          error={errors.initial}
          onChange={(initial) => update({ initial })}
        />
      </details>
    </>
  )
}
export function Review({
  d,
  v,
  edit,
  en,
}: {
  d: Draft
  v: Demand
  edit: (step: number) => void
  en: boolean
}) {
  const facts = lines(d, en, v)
  const known = !!v.times || !patternNeeded(v)
  const t = translate(en)
  const rows = [
    [<MapPin />, t('จุดที่ตรวจ', 'Gate and time'), facts[0]],
    [<CarFront />, t('ยอดรถ', 'Vehicles'), facts[1] + ' · ' + inputLabels(en)[d.input]],
    [
      <Clock3 />,
      known ? t('จังหวะรถ', 'Arrivals') : t('จังหวะที่สมมติ', 'Arrival assumption'),
      d.pattern === 'unsure' && !known
        ? t('เทียบแบบสม่ำเสมอ แบบสุ่ม และแบบกลุ่ม · ', 'Even, random and grouped · ') + describe(d, v, 'group', en)
        : known
          ? facts[2]
          : describe(d, v, d.pattern === 'group' ? 'group' : 'even', en),
    ],
    [<Ruler />, t('ช่องและพื้นที่', 'Capacity and space'), facts[3] + t(' ต่อช่อง', ' per lane')],
  ] as const
  return (
    <>
      <Heading title={t('ตรวจข้อมูลก่อนดูผล', 'Review before running')}>
        {usesSampleRows(d)
          ? t(
              'กำลังใช้ข้อมูลตัวอย่าง เลือกแถวเพื่อแก้ตัวเลขได้',
              'You are using sample arrivals. Select any row to edit.',
            )
          : t(
              'ทวนช่วงเวลาและค่าที่ใช้จำลอง เลือกแถวที่ต้องการแก้ได้เลย',
              'Check the time window and settings. Select a row to edit.',
            )}
      </Heading>
      <div className="review">
        {rows.map(([icon, name, detail], index) => (
          <button type="button" key={name} onClick={() => edit(index === 2 && known ? 1 : index)}>
            {icon}
            <span>
              <small>{name}</small>
              {detail}
            </span>
            <Pencil aria-label={t('แก้ไข', 'Edit')} />
          </button>
        ))}
      </div>
      <Notice>
        {t('รถหนึ่งคันรวมช่องว่าง ', 'Length per vehicle including gap ')}
        <b>
          {d.pitch} {t('เมตร', 'm')}
        </b>{' '}
        · {t('เริ่มมีรถรอ ', 'Starting queue ')}
        {d.initial} {t('คัน', +d.initial === 1 ? 'vehicle' : 'vehicles')}
        {d.lanes > 1 ? t(' · รถเลือกแถวที่สั้นที่สุด', ' · Shortest queue') : ''} ·{' '}
        {t('ใช้เวลาผ่านคงที่ทุกคัน', 'Fixed service time per vehicle')}
        {!known
          ? t(' จังหวะรถเป็นข้อสมมติที่ควรเทียบกับหน้างาน', '. Check the arrival assumptions against observations.')
          : ''}
      </Notice>
    </>
  )
}
export function Steps({
  d,
  v,
  step,
  edit,
  available,
  highest,
  en,
  busy,
}: {
  d: Draft
  v?: Demand
  step: number
  edit: (s: number) => void
  available: number[]
  highest: number
  en: boolean
  busy: boolean
}) {
  const previews = lines(d, en, v)
  const names = labels(en)
  const shortNames = en
    ? ['Gate', 'Count', 'Pattern', 'Lanes', 'Review']
    : ['จุดตรวจ', 'ยอดรถ', 'จังหวะ', 'ช่องทาง', 'ตรวจทาน']
  const t = translate(en)
  return (
    <aside className={step === 0 ? 'first' : ''}>
      <img src={gateArt} alt="" className="art" />
      <h2>{t('วิเคราะห์แถวคอย', 'Queue analysis')}</h2>
      <div role="navigation" className="steps" aria-label={t('ขั้นตอนกรอกข้อมูล', 'Data entry steps')}>
        {available.map((index, i) => {
          const complete = index < step
          return (
            <button
              key={index}
              type="button"
              className={complete ? 'done' : ''}
              aria-current={step === index ? 'step' : undefined}
              disabled={busy || index > highest}
              onClick={() => edit(index)}
            >
              <span className="disc">{complete ? <Check /> : i + 1}</span>
              <span className="step-description">
                {names[index]}
                {complete && <small>{previews[index]}</small>}
              </span>
              <span className="step-short">{shortNames[index]}</span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
