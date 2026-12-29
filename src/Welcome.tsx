import { ArrowRight, FolderOpen, HardDrive, Info, Plus } from 'lucide-react'
import { engineVersion, type Scenario } from './domain'
import { usesGateTemplate } from './scenarioLabel'
import { translate } from './ui'
import gate from './gate-example.svg'
import './welcome.css'

export function Brand() {
  return (
    <>
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <strong>
        Queueing Analyzer<sup>{engineVersion}</sup>
      </strong>
    </>
  )
}

interface WelcomeProps {
  en: boolean
  create: () => void
  load: () => void
  demo: () => void
}
export function Welcome({ en, create, load, demo }: WelcomeProps) {
  const t = translate(en)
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
        <button className="primary" data-testid="new-project" onClick={create}>
          <Plus />
          {t('เริ่มโครงการใหม่', 'New project')}
        </button>
        <button className="outline" data-testid="projects" onClick={load}>
          <FolderOpen />
          {t('เปิดโครงการเดิม', 'Open project')}
        </button>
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
              'ใช้ข้อมูลสมมติเปรียบเทียบเวลาบริการ 4 แบบ แล้วดูว่าแถวคอยจะล้นพื้นที่สะสมเมื่อใด',
              'Compare four service times using sample data to see when the queue exceeds the available space.',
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
}: Pick<WelcomeProps, 'en' | 'create'> & { s: Scenario; resume?: boolean }) {
  const t = translate(en)
  const gateExample = usesGateTemplate(s) && s.mode === 'des'
  return (
    <aside className="demo-notice" data-testid="demo-notice">
      <Info aria-hidden="true" />
      <div>
        <strong>{t('ข้อมูลตัวอย่าง', 'Sample data')}</strong> {t('ใช้สาธิตเท่านั้น', 'For demonstration only.')}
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
