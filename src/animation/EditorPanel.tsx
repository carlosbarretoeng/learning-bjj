import { useTranslation } from 'react-i18next'
import type { Issue, Who } from './editor'

interface Props {
  step: number
  steps: { title: string }[]
  selected: Who
  issues: Issue[]
  canUndo: boolean
  saveFailed: boolean
  saved: boolean
  onSave: () => void
  onStep: (step: number) => void
  onSelect: (who: Who) => void
  onTurn: (degrees: number) => void
  onUndo: () => void
  onReset: () => void
  onExport: () => void
  onDone: () => void
}

export function EditorPanel(props: Props) {
  const { t } = useTranslation()
  return (
    <>
      <h2>{t('editor.title')}</h2>
      <p className="hint">{t('editor.hint')}</p>
      <label>
        {t('editor.step')}
        <select value={props.step} onChange={(e) => props.onStep(Number(e.target.value))}>
          {props.steps.map((s, i) => <option key={s.title} value={i}>{i + 1}. {s.title}</option>)}
        </select>
      </label>
      <div className="row">
        {(['you', 'opponent'] as const).map((who) => (
          <button key={who} className={props.selected === who ? '' : 'secondary'} aria-pressed={props.selected === who} onClick={() => props.onSelect(who)}>{t(`upa.${who}`)}</button>
        ))}
      </div>
      <div className="row">
        <button className="secondary" onClick={() => props.onTurn(-10)}>⟲ {t('editor.turn')}</button>
        <button className="secondary" onClick={() => props.onTurn(10)}>⟳ {t('editor.turn')}</button>
      </div>
      <div className="steps" role="status">
        <strong>{props.issues.length ? t('editor.problems') : t('editor.ok')}</strong>
        {props.issues.map((issue) => (
          <span key={`${issue.who}${issue.part}${issue.problem}`}>
            {t(`upa.${issue.who}`)}, {t(`editor.part.${issue.part}`)}: {t(`editor.problem.${issue.problem}`)}
          </span>
        ))}
      </div>
      {props.saveFailed && <p role="alert">{t('editor.saveError')}</p>}
      <div className="controls">
        <button onClick={props.onSave}>{t(props.saved ? 'editor.saved' : 'editor.save')}</button>
        <div className="row">
          <button className="secondary" disabled={!props.canUndo} onClick={props.onUndo}>{t('editor.undo')}</button>
          <button className="secondary" onClick={props.onReset}>{t('editor.reset')}</button>
        </div>
        <button className="secondary" onClick={props.onExport}>{t('editor.export')}</button>
        <button className="secondary" onClick={props.onDone}>{t('editor.done')}</button>
      </div>
    </>
  )
}
