import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { FlaskConical } from 'lucide-react'
import { projectSchema, type Project, type Scenario } from '../domain'
import { guidedProject } from '../guidedScenario'
import type { TabState } from '../reload'
import { Dialog, translate, Warning } from '../ui'
import { Brand } from '../Header'
import { Wizard, type WizardProgress, type WizardStatus } from './Wizard'
import { syncSteps } from './history'
import { fresh, sample, type Draft } from './model'

export type Entry = NonNullable<TabState['form']>['entry']
export type Exit = 'cancel' | 'manual' | 'own'

interface Props {
  entry: Entry
  wizard: RefObject<WizardStatus | null>
  resume?: WizardProgress
  draft?: Draft
  en: boolean
  busy: boolean
  p: Project | null
  s?: Scenario
  warning: ReactNode
  languageButton: ReactNode
  onRun: (q: Project, origin: 'example' | 'change' | 'selection') => void
  onLeave: (target: Exit) => void
  onExample: () => void
  dismissDialog?: () => void
}

export function GuidedEntry({
  entry,
  wizard,
  resume,
  draft,
  en,
  busy,
  p,
  s,
  warning,
  languageButton,
  onRun,
  onLeave,
  onExample,
  dismissDialog,
}: Props) {
  const t = translate(en)
  const [error, fail] = useState('')
  const [discard, setDiscard] = useState<Exit>()
  useEffect(() => () => syncSteps(0), [])
  function submit(d: Draft) {
    try {
      if (entry === 'edit' && p && !wizard.current?.changed) {
        onRun(p, 'selection')
        window.scrollTo(0, 0)
        return
      }
      const q = guidedProject(
        d,
        en,
        entry === 'edit' || entry === 'append' ? (p ?? undefined) : undefined,
        entry === 'edit' ? s : undefined,
      )
      if (entry === 'recovered') q.name = t('ร่างที่กู้คืน · ', 'Recovered · ') + q.name.slice(0, 230)
      if (entry === 'example') {
        q.name = t('ตัวอย่าง · ', 'Example · ') + q.name.slice(0, 240)
        q.scenarios[0].sourceType = 'synthetic'
        q.scenarios[0].source = q.scenarios[0].source.replace(
          ' · ',
          t(' · ข้อมูลตัวอย่าง · ', ' · Sample data · '),
        )
      }
      const untouched = entry === 'example' && !wizard.current?.changed
      onRun(projectSchema.parse(q), untouched ? 'example' : 'change')
      window.scrollTo(0, 0)
    } catch (err) {
      fail(err instanceof Error ? err.message.slice(0, 300) : t('โปรดตรวจข้อมูล', 'Check your inputs'))
    }
  }
  function requestExit(target: Exit) {
    if (wizard.current?.changed) setDiscard(target)
    else leaveWizard(target)
  }
  function leaveWizard(target: Exit) {
    setDiscard(undefined)
    fail('')
    onLeave(target)
  }
  const example = entry === 'example'
  return (
    <>
      <header className="top welcome-top guide-head">
        <div className="brand">
          <Brand />
        </div>
        <div className="row tools">
          {entry === 'new' && (
            <button
              className="outline"
              onClick={() => {
                fail('')
                onExample()
              }}
            >
              <FlaskConical />
              {t('ลองตัวอย่าง', 'Example')}
            </button>
          )}
          {example && (
            <button className="outline" onClick={() => requestExit('own')}>
              {t('กรอกเอง', 'My inputs')}
            </button>
          )}
          {languageButton}
        </div>
      </header>
      <main className="guide-window">
        {warning}
        {entry === 'recovered' && (
          <Warning>
            {t(
              'โครงการเดิมเปลี่ยนไปหรือเปิดไม่ได้ ระบบกู้ร่างไว้ให้แล้ว เมื่อกดดูผลจะบันทึกเป็นโครงการแยก',
              'The original project changed or could not be opened. Your draft was recovered. Running it will save a separate project.',
            )}
          </Warning>
        )}
        {example && (
          <strong className="sample-active">
            {t(
              'ข้อมูลตัวอย่าง · บันทึกแยกเมื่อแก้ข้อมูลแล้วดูผล หรือกดบันทึก',
              'Sample data · Saved separately when you edit and run it or choose Save',
            )}
          </strong>
        )}
        <Wizard
          key={entry}
          ref={wizard}
          resume={resume}
          en={en}
          busy={busy}
          error={error}
          submit={submit}
          initial={
            entry === 'edit' && draft ? draft : { ...(example ? sample : fresh), gate: t('ประตู A', 'Gate A') }
          }
          cancel={() => requestExit('cancel')}
          dismissDialog={discard ? () => setDiscard(undefined) : dismissDialog}
          review={entry === 'edit'}
          switchToAdvanced={entry === 'new' ? () => requestExit('manual') : undefined}
        />
      </main>
      {discard && (
        <Dialog title={t('ทิ้งร่างที่กรอกไว้ไหม', 'Discard this draft?')} close={() => setDiscard(undefined)}>
          <p>
            {t(
              'ข้อมูลที่แก้ในแบบกรอกนี้ยังไม่ได้บันทึก หากทิ้งร่างจะนำกลับมาไม่ได้',
              'Your changes to this form have not been saved. Discarding the draft cannot be undone.',
            )}
          </p>
          <div className="actions">
            <button className="primary" onClick={() => setDiscard(undefined)}>
              {t('กรอกต่อ', 'Keep editing')}
            </button>
            <button onClick={() => leaveWizard(discard)}>{t('ทิ้งร่าง', 'Discard draft')}</button>
          </div>
        </Dialog>
      )}
    </>
  )
}
