import { useMemo, useState } from 'react'
import { type Scenario, type Project, projectSchema, snapshot } from './domain'
import { translate, Field, Num, Select, Dialog, Warning } from './ui'
import { scenarioLabel } from './scenarioLabel'
import { guidedPeriod } from './guidedScenario'
import { fmt, range, span } from './guided/model'
import { validation } from './Inputs'

export function Metadata({
  s,
  p,
  apply,
  en,
  close,
}: {
  p: Project
  s: Scenario
  en: boolean
  apply: (p: Project, s: Scenario) => void
  close: () => void
}) {
  const [a, edit] = useState(s),
    [b, set] = useState(p),
    t = translate(en)
  // Arrival rows are stored as offsets. Editing their origin would silently move every observation.
  const clockLocked = !!s.demandImport || s.guide?.input === 'table' || s.guide?.input === 'times'
  const windowEdit = useMemo(
    () => guidedPeriod(s, a.start, a.des.duration, en),
    [s, a.start, a.des.duration, en],
  )
  const rebuilt = windowEdit?.scenario
  const candidate = rebuilt
    ? {
        ...a,
        des: rebuilt.des,
        guide: rebuilt.guide,
        source: a.source === s.source ? rebuilt.source : a.source,
      }
    : a
  const checked = projectSchema.safeParse(snapshot(b, candidate))
  const issue = checked.error?.issues[0]
  const reason = !issue
    ? ''
    : !Number.isInteger(a.year) || a.year < 1900 || a.year > 3000
      ? t('ระบุปี ค.ศ. เป็นจำนวนเต็มตั้งแต่ 1900 ถึง 3000', 'Enter a whole analysis year from 1900 to 3000.')
      : !Number.isFinite(a.des.duration) || a.des.duration < 0.001 || a.des.duration > 604800
        ? t('ระบุระยะเวลาวัดตั้งแต่ 0.001 ถึง 604,800 วินาที', 'Enter a period from 0.001 to 604,800 seconds.')
        : !b.name.trim() || !b.timezone.trim() || !a.name.trim() || !a.gateId.trim() || !a.date || !a.start
          ? t(
              'กรอกชื่อโครงการ เขตเวลา ชื่อทางเลือก ประตู วันที่ และเวลาเริ่มให้ครบ',
              'Enter the project, time zone, scenario, gate, date and start time.',
            )
          : issue.code === 'too_big' && issue.origin === 'string'
            ? t('ข้อความยาวเกินกำหนด กรอกได้ไม่เกิน ', 'Text is too long. Maximum characters allowed · ') +
              issue.maximum
            : issue.path.includes('periods') || issue.path.includes('times')
              ? t(
                  'ระยะเวลาวัดต้องสอดคล้องกับเวลารถมาถึง ตรวจช่วงเวลาในข้อมูลรถ',
                  'The period must match the arrival schedule. Check the arrival times.',
                )
              : validation(candidate, en) ||
                t('โปรดตรวจข้อมูลโครงการและช่วงเวลาอีกครั้ง', 'Check the project details and time window.')
  const field = (k: keyof Project, name: string) => (
    <Field name={name} value={String(b[k])} set={(v) => set({ ...b, [k]: v })} />
  )
  const f = (k: keyof Scenario, name: string, type = 'text') => (
    <Field name={name} type={type} value={String(candidate[k] ?? '')} set={(v) => edit({ ...a, [k]: v })} />
  )
  return (
    <Dialog title={t('ข้อมูลโครงการและช่วงวิเคราะห์', 'Project and analysis period')} close={close} wide>
      <div className="formgrid">
        {field('name', t('ชื่อโครงการ', 'Project'))}
        {field('client', t('ผู้ว่าจ้าง', 'Client'))}
        {field('location', t('ที่ตั้ง', 'Location'))}
        {field('purpose', t('วัตถุประสงค์', 'Purpose'))}
        {field('reviewer', t('ผู้ตรวจ', 'Reviewer'))}
        <Field
          type="date"
          name={t('วันที่ประเมิน', 'Assessment date')}
          value={b.assessmentDate ?? ''}
          set={(date) => set({ ...b, assessmentDate: date || undefined })}
        />
        {field('timezone', t('เขตเวลา', 'Time zone'))}
        {field('source', t('แหล่งข้อมูลโครงการ', 'Project source'))}
      </div>
      <h3>{t('ทางเลือกและจุดบริการ', 'Scenario and facility')}</h3>
      {clockLocked && (
        <p>
          {s.demandImport
            ? t(
                'เวลาผูกกับข้อมูลที่นำเข้า หากต้องการใช้เวลาอื่น ให้สร้างทางเลือกใหม่ ตั้งช่วงเวลาแล้วนำเข้าข้อมูลอีกครั้ง',
                'Imported arrivals use this period. To change it, create a scenario, set its time window and import the arrivals again.',
              )
            : t(
                'เวลาผูกกับตารางรถ เลือก “แก้ข้อมูล” ในหน้าสรุปผลเพื่อปรับช่วงเวลาและตรวจเวลารถมาถึงพร้อมกัน',
                'The recorded arrivals use this period. Choose “Edit inputs” on the summary to review the period and arrival times together.',
              )}
        </p>
      )}
      <div className="formgrid">
        <Field
          name={t('ชื่อทางเลือก', 'Scenario')}
          value={scenarioLabel(a, en)}
          set={(name) => edit({ ...a, name })}
        />
        {f('gateId', t('ประตู', 'Gate'))}
        {f('referenceLine', t('แนวอ้างอิงตำแหน่งหยุดรถ', 'Stop line reference'))}
        <Select
          name={t('ทิศทาง', 'Direction')}
          value={a.direction}
          set={(direction) => edit({ ...a, direction })}
          items={{ in: t('ขาเข้า', 'Entry'), out: t('ขาออก', 'Exit') }}
        />
        <Select
          name={t('ประเภทวัน', 'Day type')}
          value={a.day}
          set={(day) => edit({ ...a, day })}
          items={{
            weekday: t('วันธรรมดา', 'Weekday'),
            weekend: t('วันหยุด', 'Weekend'),
            special: t('วันพิเศษ', 'Special'),
          }}
        />
        {f('date', t('วันที่', 'Date'), 'date')}
        <Field
          type="time"
          name={t('เริ่มวัดผล', 'Start time')}
          value={a.start}
          disabled={clockLocked}
          set={(start) => edit({ ...a, start })}
        />
        <Field
          name={t('ระยะเวลาวัด', 'Period')}
          type="number"
          disabled={clockLocked}
          min={windowEdit ? 60 : 0.001}
          unit={t('วินาที', 's')}
          value={Number.isFinite(a.des.duration) ? a.des.duration : ''}
          set={(text) => edit({ ...a, des: { ...a.des, duration: text === '' ? NaN : Number(text) } })}
        />
        {windowEdit && (
          <div style={{ gridColumn: '1 / -1' }} data-testid="period-preview">
            {windowEdit.draft ? (
              <p className="notice" aria-live="polite">
                <strong>
                  {range(windowEdit.draft, en)} · {span(a.des.duration, en)}
                </strong>
                <br />
                {t(
                  'คงยอดรถ ' + fmt(+windowEdit.draft.total) + ' คัน และปรับจังหวะรถเข้าให้พอดีกับช่วงเวลานี้',
                  'Keeps the vehicle count at ' +
                    fmt(+windowEdit.draft.total) +
                    ' and adjusts arrival times to fit.',
                )}
              </p>
            ) : (
              <Warning>{windowEdit.error}</Warning>
            )}
          </div>
        )}
        <Num name={t('ปีวิเคราะห์ ค.ศ.', 'Analysis year')} value={a.year} set={(year) => edit({ ...a, year })} />
        {f('phase', t('ระยะโครงการ', 'Project phase'))}
        <Select
          name={t('ระบบบริการ', 'Facility')}
          value={a.facility}
          set={(facility) => edit({ ...a, facility })}
          items={{
            barrier: t('ไม้กั้น', 'Barrier'),
            ticket: t('รับ / คืนบัตร', 'Ticket'),
            payment: t('ชำระเงิน', 'Payment'),
            LPR: 'LPR',
            RFID: 'RFID',
            manual: t('ตรวจโดยเจ้าหน้าที่', 'Manual inspection'),
            other: t('อื่น ๆ', 'Other'),
          }}
        />
        <Select
          name={t('ที่มาของข้อมูล', 'Data type')}
          value={a.sourceType}
          set={(sourceType) => edit({ ...a, sourceType })}
          items={{
            synthetic: t('ข้อมูลสมมติ', 'Synthetic'),
            assumption: t('ข้อสมมติ', 'Assumption'),
            survey: t('สำรวจ', 'Survey'),
            default: t('ค่าเริ่มต้น', 'Default'),
            user: t('ผู้ใช้ระบุ', 'User'),
            legacy: t('ข้อมูลเดิม', 'Legacy'),
          }}
        />
        {f('source', t('แหล่งที่มา / ฉบับ', 'Source / edition'))}
        {f('observedDate', t('วันที่สำรวจ', 'Survey date'), 'date')}
        {['arrival', 'service', 'geometry', 'classes', 'operations', 'quick'].map((k, i) => (
          <Field
            key={k}
            name={t(
              'ที่มา · ' + ['ปริมาณรถ', 'บริการ', 'พื้นที่', 'ขนาดรถ', 'การเปิดช่อง', 'สมการ'][i],
              'Source · ' + k,
            )}
            value={a.sources[k] ?? ''}
            set={(v) => edit({ ...a, sources: { ...a.sources, [k]: v } })}
          />
        ))}
      </div>
      {windowEdit?.error ? (
        <small>
          {t('ตรวจเวลาเริ่มและระยะเวลาวัดก่อนบันทึก', 'Check the start time and period before saving.')}
        </small>
      ) : (
        reason && <Warning>{reason}</Warning>
      )}
      <div className="actions">
        <button onClick={close}>{t('ยกเลิก', 'Cancel')}</button>
        <button
          className="primary"
          disabled={!checked.success || !!windowEdit?.error}
          onClick={() => apply(b, candidate)}
        >
          {t('บันทึกข้อมูล', 'Apply')}
        </button>
      </div>
    </Dialog>
  )
}
