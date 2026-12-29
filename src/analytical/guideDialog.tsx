import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { Dialog, Field, Select, type Translate } from '../ui'
import type { QuickInput } from './schema'
import { modelLabels, recommend, type Answers } from './guide'

function Choices<T extends string>({
  value,
  options,
  change,
}: {
  value: T
  options: readonly [T, string][]
  change: (value: T) => void
}) {
  const name = useId()
  return (
    <div className="q-choices">
      {options.map(([key, label]) => (
        <label key={key}>
          <input type="radio" name={name} checked={value === key} onChange={() => change(key)} />
          {label}
        </label>
      ))}
    </div>
  )
}

export function GuideDialog({
  input,
  t,
  apply,
  close,
  onSimulation,
  busy,
}: {
  input: QuickInput
  t: Translate
  apply: (patch: Partial<QuickInput>) => void
  close: () => void
  onSimulation?: () => void
  busy?: boolean
}) {
  const [page, go] = useState(0)
  const [a, update] = useState<Answers>({
    arrivals: '',
    c: input.c,
    routing: input.independent ? 'split' : 'shared',
    time: '',
    sd: input.sd || -1,
    admission: '',
    K: input.model.endsWith('/K') ? input.K : -1,
  })
  const set = (patch: Partial<Answers>) => update({ ...a, ...patch })
  const heading = useRef<HTMLLegendElement>(null)
  useEffect(() => {
    // Start each question below the sticky title even on short landscape screens.
    const title = heading.current
    title?.focus({ preventScroll: true })
    title?.closest('dialog')?.scrollTo(0, 0)
  }, [page])
  const answer = recommend(a)
  const independent = a.c > 1 && a.routing === 'split'
  const units = input.unit === 'veh' ? t('คัน', 'veh') : t('คน', 'people')
  const questions = [
    t('ผู้ใช้บริการมาถึงแบบไหน', 'How do arrivals occur?'),
    t('มีช่องบริการเปิดพร้อมกันกี่ช่อง', 'How many servers work at the same time?'),
    t('แต่ละครั้งใช้เวลาเท่ากันไหม', 'How long does service take?'),
    t('ถ้าแถวเต็ม ผู้มาใหม่จะทำอย่างไร', 'What happens when the queue is full?'),
    t('ตรวจแบบจำลองที่แนะนำ', 'Review the suggested model'),
  ]
  const problems = {
    c: t('ใส่จำนวนเต็ม 1 ถึง 2,048 ช่อง', 'Enter a whole number from 1 to 2,048.'),
    sd: t(
      'ใส่ค่ามากกว่า 0 ถึง 1,000,000 วินาที หากเป็นศูนย์ให้เลือกเวลาคงที่',
      'Enter a value above 0 and up to 1,000,000 seconds. For zero, choose fixed service.',
    ),
    K: t(
      'ใส่จำนวนเต็มตั้งแต่ ' + (independent ? 1 : a.c) + ' ถึง 100,000 รวมผู้ที่กำลังรับบริการ',
      'Enter a whole number from ' + (independent ? 1 : a.c) + ' to 100,000, including service.',
    ),
  }
  const reasons = {
    pattern: t(
      'สมการเหล่านี้ใช้การมาถึงแบบสุ่ม หากมาพร้อมไฟเขียวหรือมาห่างเท่ากัน ให้จำลองจังหวะที่พบจริง',
      'These models assume random arrivals. Use simulation for groups or regularly spaced arrivals.',
    ),
    unknown: t(
      'ถ้ายังไม่รู้จังหวะ ลองจำลองหลายรูปแบบหรือจดเวลาที่มาถึงแต่ละครั้งก่อน',
      'Try different arrival patterns in simulation or record individual arrival times first.',
    ),
    routing: t(
      'การเลือกแถวสั้นที่สุดหรือแบ่งแถวไม่เท่ากันต้องใช้การจำลองตามเวลา',
      'Use simulation to model shortest-queue or unequal routing.',
    ),
    multi: t(
      'สูตรหลายช่องในหน้านี้รองรับเวลาบริการแบบสุ่มชนิดเดียว ลองจำลองตามเวลาที่วัดได้แทน',
      'Multi-server formulas here assume exponential service. Use simulation for other service patterns.',
    ),
    loss: t(
      'สูตรจำกัดจำนวนรับในหน้านี้ใช้กับเวลาบริการที่เลือกไม่ได้ ให้กำหนดจำนวนรับและเวลาบริการในหน้าจำลอง',
      'The finite-capacity formulas here assume exponential service. Use a capacity limit in simulation for other service patterns.',
    ),
  }
  const failedAt = { arrivals: 0, c: 1, time: 2, sd: 2, admission: 3, K: 3 }
  const blockedAt = { pattern: 0, unknown: 0, routing: 1, multi: 2, loss: 3 }
  const issue = answer.missing && failedAt[answer.missing] === page ? answer.missing : undefined
  const redirect =
    answer.unsupported && blockedAt[answer.unsupported] === page ? answer.unsupported : undefined
  const number = (key: 'c' | 'K' | 'sd', name: string, unit: string) => (
    <Field
      name={name}
      type="number"
      min={0}
      value={a[key] === -1 ? '' : a[key]}
      unit={unit}
      set={(value) => set({ [key]: value === '' ? -1 : Number(value) })}
    />
  )
  const patch = answer.patch
  return (
    <Dialog title={t('ช่วยเลือกแบบจำลอง', 'Help me choose a model')} close={close}>
      <div className="q-guide">
        <p className="q-step">
          {page < 4
            ? t('คำถามที่ ' + (page + 1) + ' จาก 4', 'Question ' + (page + 1) + ' of 4')
            : t('ก่อนใช้แบบจำลอง', 'Before applying')}
        </p>
        <fieldset>
          <legend tabIndex={-1} ref={heading}>
            {questions[page]}
          </legend>
          {page === 0 && (
            <Choices
              value={a.arrivals}
              change={(arrivals) => set({ arrivals })}
              options={[
                [
                  'random',
                  t('มาทีละรายอย่างอิสระ อัตราเฉลี่ยค่อนข้างคงที่', 'Independently at a roughly constant average rate'),
                ],
                [
                  'pattern',
                  t('มาเป็นกลุ่ม มาตรงเวลา หรือมีช่วงเร่งด่วน', 'In groups, at regular intervals or in rushes'),
                ],
                ['unknown', t('ยังไม่แน่ใจ', 'I’m not sure')],
              ]}
            />
          )}
          {page === 1 && (
            <>
              {number('c', t('จำนวนช่องที่เปิด', 'Open servers'), t('ช่อง', 'servers'))}
              {a.c > 1 && (
                <Select
                  name={t('วิธีเลือกแถว', 'Queue routing')}
                  value={a.routing}
                  set={(routing) => set({ routing })}
                  items={{
                    shared: t('รอแถวเดียว ไปช่องที่ว่าง', 'One line for the next free server'),
                    split: t('แยกแถว สุ่มแต่ละช่องด้วยโอกาสเท่ากัน', 'Separate lines, uniform random choice'),
                    other: t('เลือกแถวสั้นที่สุดหรือวิธีอื่น', 'Shortest line or other'),
                  }}
                />
              )}
              {a.c > 1 && (
                <p className="q-hint">
                  {t(
                    'สมมติให้ทุกช่องให้บริการได้เร็วเท่ากันโดยเฉลี่ย',
                    'Assumes the same average service rate for every server.',
                  )}
                </p>
              )}
            </>
          )}
          {page === 2 && (
            <>
              <Choices
                value={a.time}
                change={(time) => set({ time })}
                options={[
                  ['fixed', t('ใช้เวลาเท่ากันทุกครั้ง', 'The same time every time')],
                  [
                    'random',
                    t(
                      'ส่วนใหญ่ใช้เวลาสั้น บางครั้งนาน ลองแบบสุ่ม',
                      'Usually short, sometimes long. Try a random model.',
                    ),
                  ],
                  ['measured', t('มีข้อมูลความผันแปรของเวลาที่วัดได้', 'I have measured service variability')],
                ]}
              />
              {a.time === 'measured' &&
                a.c === 1 &&
                number(
                  'sd',
                  t('ส่วนเบี่ยงเบนมาตรฐานของเวลา', 'Service standard deviation'),
                  t('วินาที', 'seconds'),
                )}
            </>
          )}
          {page === 3 && (
            <>
              <Choices
                value={a.admission}
                change={(admission) => set({ admission })}
                options={[
                  [
                    'unlimited',
                    t('ต่อแถวได้เรื่อย ๆ แม้แถวจะล้นพื้นที่', 'Keep waiting, even beyond the available space'),
                  ],
                  ['reject', t('เข้าไม่ได้และออกไปโดยไม่กลับมาลองใหม่', 'Leave without joining or trying again')],
                ]}
              />
              {a.admission === 'reject' &&
                !redirect &&
                number(
                  'K',
                  independent
                    ? t('จำนวนที่รับได้ต่อแถว รวมช่องบริการ', 'Limit per line including service')
                    : t('จำนวนที่รับได้ทั้งหมด รวมผู้ที่กำลังรับบริการ', 'Total limit including service'),
                  units,
                )}
            </>
          )}
          {page === 4 && patch && (
            <>
              <h3>
                {patch.model} · {modelLabels(t)[patch.model]}
              </h3>
              <p>
                {a.c} {t('ช่อง', 'server(s)')} ·{' '}
                {independent
                  ? t('แยกแถวแบบสุ่มเท่ากัน ผลต่อหนึ่งแถว', 'Uniform random split, results per line')
                  : t('แถวเดียว', 'One line')}{' '}
                ·{' '}
                {a.admission === 'reject'
                  ? t('เต็มที่ ', 'Limit of ') + a.K + ' ' + units
                  : t('ไม่จำกัดความยาวแถว', 'Unlimited queue')}
              </p>
              <p>
                {t(
                  'สมมติว่าผู้มาใหม่มาถึงแบบสุ่มอิสระในอัตราเฉลี่ยคงที่ (ปัวซง) และได้บริการตามลำดับที่มาถึง',
                  'Assumes independent arrivals at a constant average rate (Poisson) and first-come, first-served queues.',
                )}
              </p>
              <p>
                {a.time === 'fixed'
                  ? t('ใช้เวลาบริการคงที่ทุกครั้ง', 'Service takes a fixed time.')
                  : a.time === 'measured'
                    ? t(
                        'ใช้ค่าเฉลี่ยและส่วนเบี่ยงเบนมาตรฐานที่วัดได้ ',
                        'Uses the mean and a measured standard deviation of ',
                      ) +
                      a.sd +
                      ' ' +
                      t('วินาที', 's')
                    : t(
                        'สมมติให้เวลาบริการเป็นแบบเอ็กซ์โพเนนเชียล ค่าที่สั้นพบบ่อยและค่าที่ยาวพบน้อย ควรตรวจเทียบกับเวลาที่วัดได้',
                        'Assumes exponential service times. Short durations are common and long ones rarer. Check against observations.',
                      )}
              </p>
              <p className="q-hint">
                {t(
                  'ตรวจอัตรามาถึงและเวลาบริการในหน้าทฤษฎีอีกครั้งก่อนคำนวณ',
                  'Review demand and service on the Theory tab before calculating.',
                )}
              </p>
            </>
          )}
        </fieldset>
        {(issue === 'sd' || issue === 'K' || issue === 'c') && (
          <p
            role={a[issue] === -1 ? undefined : 'alert'}
            className={a[issue] === -1 ? 'q-hint' : 'q-hint warn'}
          >
            {problems[issue]}
          </p>
        )}
        {redirect && (
          <p role="status" className="notice">
            {reasons[redirect]}
            {!onSimulation &&
              t(
                ' ปิดตัวช่วยแล้วแก้ช่องที่แจ้งเตือนในหน้าทฤษฎีก่อนเปลี่ยนหน้า',
                ' Close this dialog and correct the highlighted inputs in Theory before switching to Simulation.',
              )}
          </p>
        )}
        <div className="actions">
          <button onClick={() => (page ? go(page - 1) : close())}>
            {page > 0 && <ArrowLeft />}
            {page ? t('ย้อนกลับ', 'Back') : t('ยกเลิก', 'Cancel')}
          </button>
          {redirect ? (
            onSimulation && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  close()
                  onSimulation()
                }}
              >
                {t('ไปหน้าจำลอง', 'Go to simulation')}
                <ArrowRight />
              </button>
            )
          ) : page === 4 && patch ? (
            <button
              className="primary"
              onClick={() => {
                apply(patch)
                close()
              }}
            >
              <Check />
              {t('ใช้แบบจำลองนี้', 'Apply model')}
            </button>
          ) : (
            <button className="primary" disabled={!!issue} onClick={() => go(page + 1)}>
              {page === 3 ? t('ดูคำแนะนำ', 'See suggestion') : t('ถัดไป', 'Next')}
              <ArrowRight />
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
