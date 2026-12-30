import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { drag, formatTechnique, issues, loadDraft, saveDraft, addPhase, removable, removeFrame, adjust, flipGrip, rotate, setFoot, turn, type Technique, type Who } from './editor'
import { EditorPanel } from './EditorPanel'
import { jointHandles } from './handles'
import { dojo } from './dojo'
import { mannequin } from './mannequin'
import { flows, frameOf, sample, inherit, stepOf, type Frame, type Pose } from './rig'
import { TECHNIQUES } from './techniques'
import type { TechniqueId } from '../catalog/catalog'

/** Time one segment takes: a step's time is shared by the frames that lead to it. */
function duration(frames: Frame[], time: number) {
  const step = stepOf(frames, Math.min(Math.floor(time) + 1, frames.length - 1))
  return STEP / Math.max(frameOf(frames, step) - frameOf(frames, step - 1), 1)
}
/** Seconds per step at normal speed, including a pause to read the caption. */
const STEP = 1.6
const HOLD = 0.35

export default function TechniqueViewer({ id, onClose }: { id: TechniqueId; onClose: () => void }) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const clock = useRef<{ time: number; playing: boolean; speed: number; hold: number; loop: number | null }>({ time: 0, playing: true, speed: 0.5, hold: HOLD, loop: null })
  const [ui, setUi] = useState<{ time: number; playing: boolean; speed: number; loop: number | null }>({ time: 0, playing: true, speed: 0.5, loop: null })
  const [failed, setFailed] = useState(false)
  const current = useRef<HTMLButtonElement>(null)
  // What the project has saved, if anything; App only opens the viewer when this or a draft exists.
  const [original, setOriginal] = useState(() => TECHNIQUES[id])
  const [technique, setTechnique] = useState(() => loadDraft(id, TECHNIQUES[id])!)
  const { frames } = technique
  // A technique being created opens straight in the editor.
  const [editing, setEditing] = useState(() => !TECHNIQUES[id])
  const discarded = useRef(false)
  const [selected, setSelected] = useState<Who>('you')
  const [rotating, setRotating] = useState(false)
  const [history, setHistory] = useState<Technique[]>([])
  const [saveFailed, setSaveFailed] = useState(false)
  const [saved, setSaved] = useState<Technique | null>(null)
  // The render loop and pointer handlers read the latest values from here.
  const live = useRef({ technique, frames, editing, rotating, dirty: true })
  live.current.rotating = rotating
  live.current.technique = technique
  live.current.frames = frames
  live.current.editing = editing

  const update = (patch: Partial<typeof clock.current>) => {
    Object.assign(clock.current, patch)
    const { time, playing, speed, loop } = clock.current
    setUi({ time, playing, speed, loop })
  }

  useEffect(() => {
    const element = host.current!
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setFailed(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.95
    element.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    dojo(scene, renderer)

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30)
    camera.position.set(1.05, 1.3, 1.55)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(-0.1, 0.3, -0.4)
    controls.maxPolarAngle = Math.PI / 2 - 0.05
    controls.minDistance = 0.8
    controls.maxDistance = 6


    const moveYou = mannequin(scene, { gi: 0x2447c4, trim: 0x2040b0, belt: 0x6d2f96, skin: 0xc98f6b, hair: 0x1f1611 })
    const moveOpponent = mannequin(scene, { gi: 0xdedacd, trim: 0xd2cec2, belt: 0x1f57c9, skin: 0x9a684a, hair: 0x14100d })

    const resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = element
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.zoom = Math.min(1, camera.aspect / 1.3) // keep the whole roll visible on narrow screens
      camera.updateProjectionMatrix()
    })
    resize.observe(element)

    let grabbed = live.current.frames
    const put = (next: Frame[]) => {
      live.current.frames = next
      live.current.technique = { ...live.current.technique, frames: next }
      live.current.dirty = true
      setTechnique(live.current.technique)
    }
    const handles = jointHandles(scene, camera, renderer.domElement, controls, {
      start: (who) => {
        setSelected(who)
        grabbed = live.current.frames
        setHistory((h) => [...h.slice(-49), live.current.technique])
      },
      move: (who, handle, point) => {
        const step = Math.round(clock.current.time)
        const solved = sample(live.current.frames, step)
        const other = who === 'you' ? solved.opponent : solved.you
        const next = live.current.frames.map((frame, i) => (i === step ? { ...frame, [who]: drag(frame[who], handle, point, solved[who], other) } : frame))
        put(next)
      },
      rotate: (who, handle, turned) => {
        const step = Math.round(clock.current.time)
        put(grabbed.map((frame, i) => (i === step ? { ...frame, [who]: rotate(frame[who], handle, turned) } : frame)))
      },
    })

    let last = performance.now()
    let shown = -1
    renderer.setAnimationLoop((now) => {
      const dt = Math.min((now - last) / 1000, 0.1) * clock.current.speed
      last = now
      const c = clock.current
      if (c.loop !== null) {
        // The editor's preview: from one frame to the next, over and over, resting at both ends.
        if (c.hold > 0) c.hold -= dt
        else if (c.time >= c.loop + 1) update({ time: c.loop, hold: HOLD })
        else {
          const next = Math.min(c.time + dt / duration(live.current.frames, c.time), c.loop + 1)
          update({ time: next, hold: next === c.loop + 1 ? HOLD : 0 })
        }
      } else if (c.playing) {
        if (c.hold > 0) c.hold -= dt
        else {
          const { frames } = live.current
          const end = frames.length - 1
          const next = Math.min(c.time + dt / duration(frames, c.time), Math.floor(c.time) + 1, end)
          if (c.time >= end) update({ time: 0, hold: HOLD })
          else update({ time: next, hold: Number.isInteger(next) && !flows(frames, next) ? HOLD : 0 })
        }
      }
      if (shown !== c.time || live.current.dirty) {
        shown = c.time
        live.current.dirty = false
        const { you, opponent, grips, angles } = sample(live.current.frames, shown)
        const turns = {
          you: moveYou(you, opponent, grips.you, angles.you),
          opponent: moveOpponent(opponent, you, grips.opponent, angles.opponent),
        }
        handles.setRotating(live.current.rotating)
        handles.update({ you, opponent }, live.current.editing && c.loop === null, turns)
      }
      controls.update()
      renderer.render(scene, camera)
    })

    return () => {
      renderer.setAnimationLoop(null)
      resize.disconnect()
      controls.dispose()
      handles.dispose()
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose()
          for (const material of [object.material].flat()) material.dispose()
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  // While moving towards a step, its caption is already on screen.
  const step = stepOf(frames, Math.ceil(ui.time))
  const end = frames.length - 1
  const captions = technique.captions['pt-BR']

  // Keep the current step visible when the list is taller than the panel.
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [step])

  const goTo = (time: number) => update({ time, playing: false, hold: 0 })

  useEffect(() => {
    live.current.dirty = true
  }, [frames, editing, rotating])

  // A draft survives reloads until it is saved for good.
  useEffect(() => {
    if (discarded.current) return
    try {
      saveDraft(id, technique === original ? null : technique)
    } catch {
      setSaveFailed(true)
    }
  }, [id, technique, original])

  async function save() {
    try {
      if (import.meta.env.DEV) {
        const reply = await fetch(`/__poses/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(technique) })
        if (!reply.ok) throw new Error(String(reply.status))
        // The project file is now the source; a leftover draft would hide later changes to it.
        TECHNIQUES[id] = technique
        setOriginal(technique)
        saveDraft(id, null)
      } else saveDraft(id, technique)
      setSaved(technique)
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }

  function change(next: Technique) {
    setHistory((h) => [...h.slice(-49), technique])
    setTechnique(next)
  }
  const changeFrames = (next: Frame[]) => change({ ...technique, frames: next })
  const editedFrame = () => Math.round(clock.current.time)
  const edit = (apply: (pose: Pose) => Pose) => changeFrames(frames.map((f, i) => (i === editedFrame() ? { ...f, [selected]: apply(f[selected]) } : f)))

  function reset() {
    if (original) {
      if (window.confirm(t('editor.confirmReset'))) {
        change(original)
        goTo(Math.min(editedFrame(), original.frames.length - 1))
      }
    } else if (window.confirm(t('editor.confirmDiscard'))) {
      discarded.current = true
      saveDraft(id, null)
      onClose()
    }
  }

  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([formatTechnique(technique)], { type: 'application/json' }))
    link.download = `${id}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  // Undo or removal may leave the clock past the end.
  useEffect(() => {
    if (clock.current.time > end) update({ time: end, loop: null })
  }, [end])

  return (
    <section className="viewer">
      {failed ? <p role="alert" className="stage">{t('viewer.noWebgl')}</p> : <div ref={host} className="stage" />}
      <aside className="panel">
        {editing ? (
          <EditorPanel
            step={ui.loop ?? Math.round(ui.time)}
            looping={ui.loop !== null}
            speed={ui.speed}
            onSpeed={(speed) => update({ speed })}
            onLoop={() => {
              const { loop, time } = clock.current
              // Stopping goes back to the frame that was being edited.
              if (loop !== null) update({ loop: null, time: loop, hold: 0 })
              else update({ loop: Math.round(time), time: Math.round(time), playing: false, hold: HOLD })
            }}
            frames={frames.map((f, i) => ({ step: stepOf(frames, i), tween: Boolean(f.tween) }))}
            steps={captions}
            onInsert={() => {
              const i = editedFrame()
              const next = [...frames]
              // The new frame now holds the path, so the automatic hip arc goes.
              next[i] = { ...next[i], you: { ...next[i].you, arc: undefined }, opponent: { ...next[i].opponent, arc: undefined } }
              next.splice(i + 1, 0, { ...inherit(frames[i]), tween: true })
              changeFrames(next)
              goTo(i + 1)
            }}
            onAddPhase={() => {
              const added = addPhase(technique, editedFrame(), t('editor.newPhase'))
              change(added.technique)
              goTo(added.index)
            }}
            onInherit={() => {
              const i = editedFrame()
              changeFrames(frames.map((f, index) => (index === i ? { ...f, ...inherit(frames[i - 1]) } : f)))
            }}
            onRemove={() => {
              const i = editedFrame()
              change(removeFrame(technique, i))
              goTo(Math.max(i - 1, 0))
            }}
            canRemove={removable(technique, Math.round(ui.time))}
            flow={Boolean(frames[Math.round(ui.time)]?.flow)}
            caption={frames[Math.round(ui.time)]?.tween ? undefined : captions[stepOf(frames, Math.round(ui.time))]}
            onFlow={(flow) => changeFrames(frames.map((f, i) => (i === editedFrame() ? { ...f, flow: flow || undefined } : f)))}
            onCaption={(patch) => {
              const step = stepOf(frames, editedFrame())
              change({ ...technique, captions: { 'pt-BR': captions.map((c, i) => (i === step ? { ...c, ...patch } : c)) } })
            }}
            selected={selected}
            issues={issues(frames, Math.round(ui.time))}
            canUndo={history.length > 0}
            saveFailed={saveFailed}
            rotating={rotating}
            onRotating={setRotating}
            saved={saved === technique}
            onSave={save}
            onStep={goTo}
            onSelect={setSelected}
            onTurn={(degrees) => edit((pose) => turn(pose, degrees))}
            onAdjust={(end, kind, degrees) => edit((pose) => adjust(pose, end, kind, degrees))}
            onFoot={(end, alive) => edit((pose) => setFoot(pose, end, alive))}
            onFlip={(side) => edit((pose) => flipGrip(pose, side))}
            onUndo={() => {
              setTechnique(history[history.length - 1])
              setHistory(history.slice(0, -1))
            }}
            discards={!original}
            onReset={reset}
            onExport={download}
            onDone={() => {
              update({ loop: null })
              setEditing(false)
            }}
          />
        ) : (
          <>
        <button className="secondary" onClick={onClose}>{t('actions.back')}</button>
        <h2>{t(`technique.${id}`)}</h2>
        <p className="legend"><span className="you">● {t('viewer.you')}</span> <span className="opponent">● {t('viewer.opponent')}</span></p>
        <ol className="steps">
          {captions.map((caption, index) => (
            <li key={index}>
              <button ref={index === step ? current : undefined} className="step" aria-current={index === step ? 'step' : undefined} onClick={() => goTo(frameOf(frames, index))}>
                <strong>{index + 1}. {caption.title}</strong>
                <span>{caption.detail}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="controls">
          <input type="range" aria-label={t('viewer.timeline')} min={0} max={end} step={0.01} value={ui.time} onChange={(e) => goTo(Number(e.target.value))} />
          <div className="row">
            <button className="secondary" onClick={() => goTo(frameOf(frames, Math.max(stepOf(frames, Math.ceil(ui.time)) - 1, 0)))}>{t('viewer.previous')}</button>
            <button onClick={() => update({ playing: !ui.playing })}>{t(ui.playing ? 'viewer.pause' : 'viewer.play')}</button>
            <button className="secondary" onClick={() => goTo(frameOf(frames, stepOf(frames, Math.floor(ui.time) + 1)))}>{t('viewer.next')}</button>
          </div>
          <div className="row">
            {[0.25, 0.5, 1].map((speed) => (
              <button key={speed} className={ui.speed === speed ? '' : 'secondary'} aria-pressed={ui.speed === speed} onClick={() => update({ speed })}>{speed.toLocaleString('pt-BR')}×</button>
            ))}
          </div>
        </div>
        <button className="secondary" onClick={() => { goTo(Math.round(ui.time)); setEditing(true) }}>{t('editor.open')}</button>
          </>
        )}
      </aside>
    </section>
  )
}
