import type { ReactNode } from 'react'
import { Activity, BookOpen, Columns2, FileText, FolderOpen, Save } from 'lucide-react'
import { engineVersion } from './domain'
import type { TabState } from './reload'
import { translate } from './ui'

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

type View = TabState['view']

export function WorkspaceHeader({
  en,
  view,
  navigate,
  projects,
  save,
  disabled,
  blockReport,
  children,
}: {
  en: boolean
  view: View
  navigate: (v: View) => void
  projects: () => void
  save?: () => void
  disabled: boolean
  blockReport: boolean
  children: ReactNode
}) {
  const t = translate(en)
  const nav = {
    des: [<Activity />, t('จำลองแถวคอย', 'Simulation')],
    compare: [<Columns2 />, t('เปรียบเทียบ', 'Compare')],
    report: [<FileText />, t('รายงาน', 'Reports')],
    quick: [<BookOpen />, t('ทฤษฎี', 'Theory')],
  } as const
  return (
    <header className="top">
      <button className="brand" onClick={() => projects()}>
        <Brand />
      </button>
      <nav>
        {(Object.keys(nav) as View[]).map((v) => (
          <button
            key={v}
            data-testid={'nav-' + v}
            title={v === 'quick' ? t('ทฤษฎีใช้ข้อมูลแยกจากการจำลอง', 'Theory uses separate inputs') : undefined}
            disabled={disabled || (v === 'report' && blockReport)}
            aria-current={view === v ? 'page' : undefined}
            onClick={() => navigate(v)}
          >
            {nav[v][0]}
            {nav[v][1]}
          </button>
        ))}
      </nav>
      <div className="row tools">
        <button
          title={t('โครงการ', 'Projects')}
          aria-label={t('โครงการ', 'Projects')}
          data-testid="projects"
          onClick={() => projects()}
        >
          <FolderOpen />
        </button>
        <button
          title={t('บันทึก', 'Save')}
          aria-label={t('บันทึก', 'Save')}
          data-testid="save"
          disabled={!save}
          onClick={save}
        >
          <Save />
        </button>
        {children}
      </div>
    </header>
  )
}
