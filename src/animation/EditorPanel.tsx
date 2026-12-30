import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Issue, Who } from './editor'
import type { End } from './rig'

interface Props {
  step: number
  steps: { title: string }[]
  frames: { step: number; tween: boolean }[]
  onInsert: () => void
  onInherit: () => void
  looping: boolean
  speed: number
  onSpeed: (speed: number) => void
  onLoop: () => void
  onRemove: () => void
  selected: Who
  issues: Issue[]
  canUndo: boolean
  saveFailed: boolean
  rotating: boolean
  onRotating: (rotating: boolean) => void
  saved: boolean
  onSave: () => void
  onStep: (step: number) => void
  onSelect: (who: Who) => void
  onTurn: (degrees: number) => void
  onAdjust: (end: End, kind: 'twist' | 'flex', degrees: number) => void
  onFoot: (end: End, alive: boolean) => void
  onFlip: (side: 'l' | 'r') => void
  onUndo: () => void
  onReset: () => void
  onExport: () => void
  onDone: () => void
}

export function EditorPanel(props: Props) {
  const { t } = useTranslation()
  const [end, setEnd] = useState<End>('l')
  const joint = end.endsWith('Foot') ? 'ankle' : 'wrist'
  if (props.looping) {
    return (
      <>
        <h2>{t('editor.title')}</h2>
        <p className="hint">{t('editor.looping')}</p>
        <div className="row">
          {[0.25, 0.5, 1].map((speed) => (
            <button key={speed} className={props.speed === speed ? '' : 'secondary'} aria-pressed={props.speed === speed} onClick={() => props.onSpeed(speed)}>{speed.toLocaleString('pt-BR')}×</button>
          ))}
        </div>
        <button onClick={props.onLoop}>{t('editor.stopLoop')}</button>
      </>
    )
  }
  return (
    <>
      <h2>{t('editor.title')}</h2>
      <p className="hint">{t('editor.hint')}</p>
      <label>
        {t('editor.step')}
        <select value={props.step} onChange={(e) => props.onStep(Number(e.target.value))}>
          {props.frames.map((f, i) => (
            <option key={i} value={i}>
              {f.tween ? `↳ ${f.step}.${i - props.frames.slice(0, i).map((other) => other.tween).lastIndexOf(false)}` : `${f.step + 1}. ${props.steps[f.step].title}`}
            </option>
          ))}
        </select>
      </label>
      <button className="secondary" disabled={props.step === 0} onClick={props.onInherit}>{t('editor.inherit')}</button>
      <button disabled={props.step >= props.frames.length - 1} onClick={props.onLoop}>{t('editor.loop')}</button>
      <div className="row">
        <button className="secondary" disabled={props.step >= props.frames.length - 1} onClick={props.onInsert}>{t('editor.insert')}</button>
        <button className="secondary" disabled={!props.frames[props.step]?.tween} onClick={props.onRemove}>{t('editor.remove')}</button>
      </div>
      <div className="row">
        {(['you', 'opponent'] as const).map((who) => (
          <button key={who} className={props.selected === who ? '' : 'secondary'} aria-pressed={props.selected === who} onClick={() => props.onSelect(who)}>{t(`upa.${who}`)}</button>
        ))}
      </div>
      <div className="row">
        {[false, true].map((rings) => (
          <button key={String(rings)} className={props.rotating === rings ? '' : 'secondary'} aria-pressed={props.rotating === rings} onClick={() => props.onRotating(rings)}>{t(rings ? 'editor.rings' : 'editor.arrows')}</button>
        ))}
      </div>
      <div className="row">
        <button className="secondary" onClick={() => props.onTurn(-10)}>⟲ {t('editor.turn')}</button>
        <button className="secondary" onClick={() => props.onTurn(10)}>⟳ {t('editor.turn')}</button>
      </div>
      <label>
        {t('editor.adjust')}
        <select value={end} onChange={(e) => setEnd(e.target.value as End)}>
          {(['l', 'r', 'lFoot', 'rFoot'] as const).map((e) => <option key={e} value={e}>{t(`editor.end.${e}`)}</option>)}
        </select>
      </label>
      <div className="angles">
        {([['twist', -15, '⟲'], ['twist', 15, '⟳'], ['flex', -15, '↑'], ['flex', 15, '↓']] as const).map(([kind, degrees, icon]) => {
          const label = t(`editor.${joint}.${kind}${degrees > 0 ? 'More' : 'Less'}`)
          return (
            <button key={icon} className="secondary" title={label} aria-label={label} onClick={() => props.onAdjust(end, kind, degrees)}>{icon}</button>
          )
        })}
      </div>
      {joint === 'ankle' && (
        <div className="row">
          <button className="secondary" onClick={() => props.onFoot(end, true)}>{t('editor.footAlive')}</button>
          <button className="secondary" onClick={() => props.onFoot(end, false)}>{t('editor.footDead')}</button>
        </div>
      )}
      {(end === 'l' || end === 'r') && (
        <button className="secondary" onClick={() => props.onFlip(end)}>{t('editor.flip')}</button>
      )}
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
