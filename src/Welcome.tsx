import { ArrowRight, FolderOpen, HardDrive, History, Info, Plus } from 'lucide-react'
import type { Scenario } from './domain'
import { usesGateTemplate } from './scenarioLabel'
import { translate } from './ui'
import gate from './gate-example.svg'
import './welcome.css'

interface WelcomeProps {
  en: boolean
  hasDraft: boolean
  create: () => void
  load: () => void
  demo: () => void
  latest?: { name: string; resume: () => void }
}
export function Welcome({ en, hasDraft, create, load, demo, latest }: WelcomeProps) {
  const t = translate(en)
  const resumeLabel = t('ทำงานต่อจากครั้งก่อน', 'Resume last project')
  return (
    <div className="welcome" data-testid="welcome">
      <section className="welcome-actions">
        <h1>{t('วิเคราะห์แถวคอย', 'Queue analysis')}</h1>
        <p>
          {t(
            'ดูว่าแถวรถจะยาวแค่ไหน ใช้ยอดรถ เวลาผ่านประตู และระยะที่มี กรอกทีละขั้นได้เลย',
            'Check how far the queue may reach. Start with a vehicle count, service time or rate, and available space.',
          )}
        </p>
        {latest && (
          <button
            className="primary welcome-resume"
            data-testid="resume-project"
            aria-label={resumeLabel}
            aria-describedby="last-project-name"
            onClick={latest.resume}
          >
            <History />
            <span>
              {resumeLabel}
              <span id="last-project-name" title={latest.name} dir="auto">
                {latest.name}
              </span>
            </span>
            <ArrowRight />
          </button>
        )}
        <div className={latest ? 'welcome-other' : undefined}>
          <button className={latest ? 'outline' : 'primary'} data-testid="new-project" onClick={create}>
            {hasDraft ? <History /> : <Plus />}
            {hasDraft ? t('กลับไปข้อมูลของฉัน', 'Back to my inputs') : t('เริ่มโครงการใหม่', 'New project')}
          </button>
          <button className="outline" data-testid="projects" onClick={load}>
            <FolderOpen />
            {t('เปิดโครงการเดิม', 'Open project')}
          </button>
        </div>
        <small>
          <HardDrive />
          {t(
            'งานเก็บในเบราว์เซอร์นี้ ใช้ไฟล์ JSON เมื่อต้องย้ายเครื่อง',
            'Projects stay in this browser. Open a JSON file to bring work from another device.',
          )}
        </small>
      </section>
      <section className="welcome-demo panel">
        <img src={gate} alt="" width="520" height="214" />
        <div>
          <h2>{t('ตัวอย่างแถวคอยหน้าไม้กั้น', 'Gate queue example')}</h2>
          <p>
            {t(
              'ลองเวลาผ่านประตู 4 แบบ แล้วดูว่าเมื่อไรแถวรถจะล้นพื้นที่',
              'Try four service times and see when the queue runs out of space.',
            )}
          </p>
          <button className="demo-link" data-testid="try-example" onClick={demo}>
            {t('ทดลองใช้งาน', 'Try example')}
            <ArrowRight />
          </button>
        </div>
      </section>
    </div>
  )
}

export function DemoNotice({
  s,
  en,
  create,
  resume,
  temporary,
}: Pick<WelcomeProps, 'en' | 'create'> & { s: Scenario; resume?: boolean; temporary: boolean }) {
  const t = translate(en)
  const gateExample = usesGateTemplate(s) && s.mode === 'des'
  return (
    <aside className="demo-notice" data-testid="demo-notice">
      <Info aria-hidden="true" />
      <div>
        <strong>{t('ข้อมูลตัวอย่าง', 'Sample data')}</strong> {t('ใช้สาธิตเท่านั้น', 'For demonstration only.')}
        {temporary && (
          <div>
            {t(
              'ตัวอย่างนี้จะบันทึกแยกเมื่อแก้ข้อมูลหรือกดบันทึก',
              'This example is saved separately when you edit it or choose Save.',
            )}
          </div>
        )}
        {gateExample && (
          <div>
            {t(
              'โจทย์เริ่มต้นมีรถเข้าเป็นกลุ่ม 300 คันใน 1 ชั่วโมง ผ่านไม้กั้นช่องเดียว มีพื้นที่สะสม 30 เมตร ลองเปลี่ยนเวลาบริการเพื่อดูว่าแถวคอยจะล้นพื้นที่เมื่อใด',
              'The example starts with 300 vehicles arriving in groups over one hour, one gate lane and 30 m of storage. Change the service time to see when the queue exceeds that space.',
            )}
          </div>
        )}
      </div>
      <button onClick={create}>
        {resume ? (
          t('กลับไปข้อมูลของฉัน', 'Back to my inputs')
        ) : (
          <>
            <Plus />
            {t('เริ่มโครงการใหม่', 'New project')}
          </>
        )}
      </button>
    </aside>
  )
}
