import { useRef, useState } from 'react'
import { desSchema } from './des/schema'
import { editSimulation } from './sampling'
import { rateAtImport } from './domain'
import { translate, Field, Select, Dialog, Warning, Table } from './ui'
import { display } from './trace'
import { importedSourcePrefix } from './scenarioLabel'
import { excel, guess, sheet, periods, type Mapping, type ImportKind } from './import'
import type { Settings } from './Inputs'

export function DemandImport({ s, change, en, close }: { close: () => void } & Settings) {
  const request = useRef(0)
  const [reading, setReading] = useState(false)
  const t = translate(en),
    [raw, write] = useState(''),
    [map, assign] = useState<Mapping>(guess([])),
    [kind, mode] = useState<ImportKind>(s.des.arrival.kind === 'platoon' ? 'platoon' : 'fixed'),
    [unit, units] = useState<'rate' | 'count'>('count'),
    [split, setSplit] = useState(''),
    [source, setSource] = useState('Paste'),
    [sheetName, setSheetName] = useState(''),
    [err, error] = useState('')
  function load(v: string) {
    write(v)
    try {
      const headers = sheet(v).headers
      const h = guess(headers)
      assign(h)
      const hourly = /rate/i.test(h.value)
      units(hourly ? 'rate' : 'count')
      if (
        !h.end &&
        h.start &&
        !h.value &&
        (headers.length === 1 || /^(arrival|arrival_s|timestamp|เวลามาถึง|เวลาเข้า)$/i.test(h.start))
      )
        mode('observed')
      else if (kind === 'observed' || (hourly && (kind === 'fixed' || kind === 'platoon'))) mode('constant')
      error('')
    } catch (e) {
      error(String(e))
    }
  }
  const allocation = !map.gate && kind !== 'observed' ? split : ''
  let headers: string[] = [],
    res: ReturnType<typeof periods> | undefined,
    issue = ''
  try {
    if (raw) {
      headers = sheet(raw).headers
      res = periods(raw, map, s, kind, unit, allocation, source, sheetName)
      const check = desSchema.safeParse({ ...s.des, arrival: res.arrival })
      if (!check.success)
        issue = check.error.issues
          .map((x) => x.path.join('.') + ' ' + x.message)
          .slice(0, 4)
          .join(' · ')
    }
  } catch (e) {
    issue = String(e)
  }
  return (
    <Dialog title={t('นำเข้าปริมาณรถ', 'Import demand')} close={close} wide>
      <p>
        {t(
          'วางจาก Excel หรือเปิด CSV / XLSX ชีตแรก เวลา HH:mm:ss หรือวินาทีจากเริ่มวัด ใช้เฉพาะ',
          'Paste from Excel or open CSV / XLSX first sheet. HH:mm:ss or relative seconds. Use only',
        )}{' '}
        {s.gateId} / {s.direction} · {s.start} · {s.des.duration} s
      </p>
      <input
        aria-label="CSV / XLSX"
        type="file"
        accept=".csv,.xlsx,.tsv,.txt"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          const id = ++request.current
          setReading(true)
          error('')
          try {
            const r = await excel(f)
            if (request.current !== id) return
            setSource(f.name)
            setSheetName(r.sheetName)
            load(r.raw)
          } catch (x) {
            if (request.current !== id) return
            error(String(x))
            write('')
          } finally {
            if (request.current === id) setReading(false)
          }
        }}
      />
      {reading && <p role="status">{t('กำลังอ่านไฟล์…', 'Reading file…')}</p>}
      <textarea
        aria-label="Paste"
        rows={5}
        placeholder={'gate,direction,start,end,count_veh'}
        value={raw}
        onChange={(e) => {
          request.current++
          setReading(false)
          setSource('Paste')
          setSheetName('')
          load(e.target.value)
        }}
      />
      <div className="formgrid">
        <Select
          name={t('สร้างเวลาเข้า', 'Arrival rule')}
          value={kind}
          set={mode}
          items={{
            fixed: t('สุ่มตรึงยอด', 'Fixed count'),
            constant: t('ช่วงห่างคงที่', 'Constant'),
            poisson: 'Poisson',
            platoon: t('ตรวจยอดกับกลุ่มที่ตั้งไว้', 'Verify platoon totals'),
            observed: t('เวลาเข้ารายคัน', 'Timestamps'),
          }}
        />
        {kind !== 'observed' && (
          <Select
            name={t('หน่วย', 'Unit')}
            value={unit}
            set={units}
            items={{ count: t('คันต่อช่วง', 'Count per interval'), rate: t('คันต่อชั่วโมง', 'Rate per hour') }}
          />
        )}
        {headers.length > 0 &&
          (Object.keys(map) as (keyof Mapping)[])
            .filter((k) => (kind === 'observed' ? k !== 'end' && k !== 'value' : k !== 'classId'))
            .map((k) => (
              <Select
                name={k}
                key={k}
                value={map[k]}
                set={(x) => assign({ ...map, [k]: x })}
                items={Object.fromEntries(['', ...headers].map((h) => [h, h || '—']))}
              />
            ))}
      </div>
      {!map.gate && kind !== 'observed' && (
        <>
          <Field
            name={t('แบ่งยอดตามประตู (%) เช่น A=60,B=40', 'Gate split (%) e.g. A=60,B=40')}
            value={split}
            set={setSplit}
          />
          <small>
            {t(
              'เว้นว่างเพื่อใช้ยอดทั้งหมดกับประตูที่เลือก แบ่งจำนวนเต็มรายช่วงตามเศษมากที่สุด กรณีเท่ากันให้ประตูที่ระบุก่อน',
              'Leave blank for the selected gate only. Assign remaining vehicles by largest remainder per interval, ties in listed order.',
            )}
          </small>
        </>
      )}
      {(err || issue) && <Warning>{err || issue}</Warning>}
      {res && (
        <>
          <p>
            {t('ตัวอย่างข้อมูลที่เลือก', 'Selected input preview')} · {source} {sheetName} · {s.gateId} /{' '}
            {s.direction} · {Math.min(8, res.evidence.rows.length)} / {res.evidence.rows.length}
          </p>
          <Table
            head={[
              t('แถว', 'Row'),
              t('เริ่ม', 'Start'),
              t('สิ้นสุด', 'End'),
              t('ต้นฉบับ', 'Original'),
              t('จัดสรร', 'Allocated') +
                ' (' +
                (unit === 'rate' && kind !== 'observed' ? 'veh/h' : 'veh') +
                ')',
              'veh/h',
            ]}
            rows={res.evidence.rows
              .slice(0, 8)
              .map((r) => [
                r[0],
                r[1],
                r[2],
                r[3] || r[4],
                r[7],
                display(rateAtImport(r, res!.evidence.unit)),
              ])}
          />
          <Table
            head={[t('ประตู / ทิศทาง', 'Gate / direction'), t('รวมตามข้อมูลนำเข้า (คัน)', 'Total input (veh)')]}
            rows={[...res.groups]}
          />
        </>
      )}
      <div className="actions">
        <button onClick={close}>{t('ยกเลิก', 'Cancel')}</button>
        <button
          className="primary"
          disabled={reading || !res || !!err || !!issue}
          onClick={() => {
            if (res) {
              change({
                ...editSimulation(s, { arrival: res.arrival }),
                demandImport: res.evidence,
                source: s.sourceType === 'synthetic' ? importedSourcePrefix + s.source : s.source,
                sources: {
                  ...s.sources,
                  arrival:
                    source +
                    (sheetName ? ' / ' + sheetName : '') +
                    ' · ' +
                    (kind === 'observed' ? 'timestamp' : unit) +
                    ' · ' +
                    JSON.stringify(res.evidence.mapping) +
                    (allocation ? ' · % ' + allocation + ' · largest remainder per count interval' : ''),
                },
                sourceType: 'user',
              })
              close()
            }
          }}
        >
          {t('ใช้ข้อมูลชุดนี้', 'Apply data')}
        </button>
      </div>
    </Dialog>
  )
}
