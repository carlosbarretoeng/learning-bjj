/** Pure logic behind the pose editor: dragging joints, warnings and saved poses. */
import { armAngles, armInTorso, legAngles, LEG_LIMITS, LIMITS } from './anatomy'
import { add, frameOf, inherit, LENGTHS, length, sample, scale, stepOf, sub, type End, type Fighter, type Frame, type Joint, type Joints, type Pose, type Side, type Vec } from './rig'

export type Who = Fighter
export const HANDLES = [
  'lShoulder', 'rShoulder', 'lWrist', 'rWrist', 'lElbow', 'rElbow', 'lAnkle', 'rAnkle', 'lKnee', 'rKnee', 'pelvis', 'chest',
] as const satisfies readonly Joint[]
export type Handle = (typeof HANDLES)[number]

/** A hand dropped this close to the other body's wrist or elbow holds it. */
const SNAP = 0.12
const round = (v: Vec) => v.map((x) => Math.round(x * 1000) / 1000) as Vec

export function drag(pose: Pose, handle: Handle, point: Vec, joints: Joints, other: Joints): Pose {
  const side = handle[0] as Side
  if (handle === 'pelvis') return { ...pose, pelvis: round(point) }
  if (handle === 'chest') return { ...pose, spine: round(sub(point, pose.pelvis)) }
  if (handle.endsWith('Shoulder')) return dragShoulder(pose, side, point)
  if (handle.endsWith('Ankle')) return { ...pose, [`${side}Foot`]: round(point) }
  if (handle.endsWith('Wrist')) {
    const grip = (['lWrist', 'rWrist', 'lElbow', 'rElbow'] as const).find((j) => length(sub(other[j], point)) < SNAP)
    return { ...pose, [`${side}Hand`]: grip ?? round(point) }
  }
  // Elbows and knees only choose which way the limb bends.
  const root = joints[handle.endsWith('Elbow') ? (`${side}Shoulder` as Joint) : `${side}Hip` as Joint]
  const end = joints[handle.endsWith('Elbow') ? (`${side}Wrist` as Joint) : `${side}Ankle` as Joint]
  return { ...pose, [handle]: round(sub(point, scale(add(root, end), 0.5))) }
}

const unit = (v: Vec) => scale(v, 1 / (length(v) || 1))
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Twists and leans the trunk so that a shoulder follows the pointer; the hips stay put. */
function dragShoulder(pose: Pose, side: Side, point: Vec): Pose {
  const sign = side === 'l' ? -1 : 1
  const spine = unit(pose.spine)
  const chest = add(pose.pelvis, scale(spine, LENGTHS.spine))
  const reach = scale(sub(point, chest), sign)
  const flat = sub(reach, scale(spine, reach[0] * spine[0] + reach[1] * spine[1] + reach[2] * spine[2]))
  const right = length(flat) < 0.02 ? unit(cross(pose.front, spine)) : unit(flat)
  const leaned = unit(sub(sub(point, scale(right, sign * LENGTHS.shoulder)), pose.pelvis))
  return { ...pose, spine: round(leaned), front: round(unit(cross(leaned, right))) }
}

export const RANGE = { wrist: { twist: 90, flex: 70 }, ankle: { twist: 45, flex: 50 } }

export function adjust(pose: Pose, end: End, kind: 'twist' | 'flex', degrees: number): Pose {
  const key = `${end}${kind === 'twist' ? 'Twist' : 'Flex'}` as const
  const limit = RANGE[end.endsWith('Foot') ? 'ankle' : 'wrist'][kind]
  return { ...pose, [key]: Math.min(Math.max((pose[key] ?? 0) + degrees, -limit), limit) }
}

/** A live foot pulls the toes towards the shin; a dead one lets the instep stretch out. */
export function setFoot(pose: Pose, end: End, alive: boolean): Pose {
  return { ...pose, [`${end}Flex`]: alive ? -30 : 40 }
}

export function flipGrip(pose: Pose, side: 'l' | 'r'): Pose {
  return { ...pose, [`${side}Flip`]: !pose[`${side}Flip`] }
}

export type Quat = [x: number, y: number, z: number, w: number]

/** Joints that show rings in rotate mode, and the wrist or ankle each one drives. */
export const ROTATABLE: Partial<Record<Handle, End | 'trunk'>> = {
  lWrist: 'l', rWrist: 'r', lAnkle: 'lFoot', rAnkle: 'rFoot', pelvis: 'trunk', chest: 'trunk',
}

const spin = (v: Vec, [x, y, z, w]: Quat): Vec => {
  const t = scale(cross([x, y, z], v), 2)
  return add(add(v, scale(t, w)), cross([x, y, z], t))
}

/**
 * Applies a ring drag to the pose it started from. For the trunk `turned` is a rotation in the
 * world; for a wrist or ankle it is relative to the hand or foot itself.
 */
export function rotate(pose: Pose, handle: Handle, turned: Quat): Pose {
  const end = ROTATABLE[handle]
  if (!end) return pose
  if (end === 'trunk') return { ...pose, spine: round(spin(pose.spine, turned)), front: round(spin(pose.front, turned)) }
  const [x, y, z, w] = turned
  const degrees = (part: number) => Math.round((2 * Math.atan(part / (w || 1e-9)) * 180) / Math.PI)
  const mirror = handle[0] === 'l' ? -1 : 1
  // Hands twist about their fingers (y), feet about the vertical of the sole (z); both bend about x.
  const twisted = adjust(pose, end, 'twist', mirror * degrees(end.endsWith('Foot') ? z : y))
  return adjust(twisted, end, 'flex', -degrees(x))
}

/** Turns a fighter around their own spine (rolling onto one side). */
export function turn(pose: Pose, degrees: number): Pose {
  const l = length(pose.spine) || 1
  const [x, y, z] = scale(pose.spine, 1 / l)
  const [a, b, c] = pose.front
  const cos = Math.cos((degrees * Math.PI) / 180)
  const sin = Math.sin((degrees * Math.PI) / 180)
  const along = (x * a + y * b + z * c) * (1 - cos)
  return {
    ...pose,
    front: round([
      a * cos + (y * c - z * b) * sin + x * along,
      b * cos + (z * a - x * c) * sin + y * along,
      c * cos + (x * b - y * a) * sin + z * along,
    ]),
  }
}

export interface Issue {
  who: Who
  part: 'lArm' | 'rArm' | 'lLeg' | 'rLeg' | 'body'
  problem: 'twisted' | 'overBent' | 'behind' | 'across' | 'inTorso' | 'belowMat'
}

export function issues(frames: Frame[], step: number): Issue[] {
  const solved = sample(frames, step)
  return (['you', 'opponent'] as const).flatMap((who) => {
    const joints = solved[who]
    const found: Issue[] = []
    for (const side of ['l', 'r'] as const) {
      const arm = armAngles(joints, side)
      const leg = legAngles(joints, side)
      const report = (part: Issue['part'], problem: Issue['problem'], bad: boolean) => bad && found.push({ who, part, problem })
      report(`${side}Arm`, 'twisted', arm.rotation > LIMITS.rotation)
      report(`${side}Arm`, 'overBent', arm.flexion > LIMITS.flexion)
      report(`${side}Arm`, 'behind', arm.behind > LIMITS.behind)
      report(`${side}Arm`, 'across', arm.across > LIMITS.across)
      report(`${side}Arm`, 'inTorso', armInTorso(joints, side, joints) > 0.1)
      report(`${side}Leg`, 'overBent', leg.hip < LEG_LIMITS.hip || leg.knee > LEG_LIMITS.knee)
      report(`${side}Leg`, 'behind', leg.behind > LEG_LIMITS.behind)
      report(`${side}Leg`, 'across', leg.across > LEG_LIMITS.across)
    }
    if (Object.values(joints).some((p) => p[1] < 0)) found.push({ who, part: 'body', problem: 'belowMat' })
    return found
  })
}

export interface Caption {
  title: string
  detail: string
}

/** Everything the editor makes: the poses, and what each captioned step says in each language. */
export interface Technique {
  captions: { 'pt-BR': Caption[] }
  frames: Frame[]
}

const isVec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n))
const isPose = (p: unknown) =>
  typeof p === 'object' && p !== null &&
  ['pelvis', 'spine', 'front', 'lFoot', 'rFoot', 'lElbow', 'rElbow', 'lKnee', 'rKnee'].every((k) => isVec((p as Record<string, unknown>)[k])) &&
  ['lTwist', 'rTwist', 'lFlex', 'rFlex', 'lFootTwist', 'rFootTwist', 'lFootFlex', 'rFootFlex'].every((k) => {
    const angle = (p as Record<string, unknown>)[k]
    return angle === undefined || Number.isFinite(angle)
  }) &&
  ['lHand', 'rHand'].every((k) => {
    const hand = (p as Record<string, unknown>)[k]
    return isVec(hand) || (HANDLES as readonly unknown[]).includes(hand)
  })

export function validTechnique(data: unknown): data is Technique {
  const { captions, frames } = (data ?? {}) as Partial<Technique>
  const texts = captions?.['pt-BR']
  return (
    Array.isArray(frames) && Array.isArray(texts) && frames.length > 1 &&
    frames.filter((f) => !f?.tween).length === texts.length && !frames[0]?.tween && !frames[frames.length - 1]?.tween &&
    frames.every((f) => isPose(f?.you) && isPose(f?.opponent)) &&
    texts.every((c) => typeof c?.title === 'string' && typeof c?.detail === 'string')
  )
}

/** Same layout as the checked-in files: one caption or fighter per line, so diffs stay readable. */
export const formatTechnique = ({ captions, frames }: Technique) => {
  const texts = captions['pt-BR'].map((c) => `  ${JSON.stringify(c)}`)
  const poses = frames.map(
    (f) => `  {${f.tween ? '"tween":true,\n   ' : ''}${f.flow ? '"flow":true,\n   ' : ''}"you":${JSON.stringify(f.you)},\n   "opponent":${JSON.stringify(f.opponent)}}`,
  )
  return `{\n"captions": {"pt-BR": [\n${texts.join(',\n')}\n]},\n"frames": [\n${poses.join(',\n')}\n]\n}\n`
}

/** A two-step technique that stays on one position, ready to be moved. */
export function newTechnique(from: Frame, title: string): Technique {
  return {
    captions: { 'pt-BR': [{ title, detail: '' }, { title, detail: '' }] },
    frames: [inherit(from), inherit(from)],
  }
}

/** Adds a captioned step after the one the frame at `index` is, or leads to. */
export function addPhase({ captions, frames }: Technique, index: number, title: string): { technique: Technique; index: number } {
  const step = stepOf(frames, index)
  const end = frameOf(frames, step)
  const next = [...frames]
  next.splice(end + 1, 0, inherit(frames[end]))
  const texts = [...captions['pt-BR']]
  texts.splice(step + 1, 0, { title, detail: '' })
  return { technique: { captions: { 'pt-BR': texts }, frames: next }, index: end + 1 }
}

/** Whether a frame may go: any in-between one, or a step while more than two remain. */
export const removable = ({ captions, frames }: Technique, index: number) => Boolean(frames[index]?.tween) || captions['pt-BR'].length > 2

export function removeFrame(technique: Technique, index: number): Technique {
  const { captions, frames } = technique
  if (!removable(technique, index)) return technique
  const texts = frames[index].tween ? captions['pt-BR'] : captions['pt-BR'].filter((_, i) => i !== stepOf(frames, index))
  const next = frames.filter((_, i) => i !== index)
  // The movement starts and ends on a captioned step.
  while (next[0].tween) next.shift()
  while (next[next.length - 1].tween) next.pop()
  return { captions: { 'pt-BR': texts }, frames: next }
}

const key = (id: string) => `learning-bjj:poses:${id}`

/** The draft kept in the browser, or the saved technique when there is none or it is broken. */
export function loadDraft(id: string, saved?: Technique, storage: Pick<Storage, 'getItem'> = localStorage): Technique | undefined {
  try {
    let data: unknown = JSON.parse(storage.getItem(key(id)) ?? 'null')
    // Drafts from before captions were editable hold only the frames.
    if (Array.isArray(data) && saved) {
      const flowing = new Set(saved.frames.flatMap((f, i) => (f.flow ? [stepOf(saved.frames, i)] : [])))
      const old = data as Frame[]
      data = { captions: saved.captions, frames: old.map((f, i) => (!f.tween && flowing.has(stepOf(old, i)) ? { ...f, flow: true } : f)) }
    }
    return validTechnique(data) ? data : saved
  } catch {
    return saved
  }
}

export function saveDraft(id: string, technique: Technique | null, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  if (technique) storage.setItem(key(id), JSON.stringify(technique))
  else storage.removeItem(key(id))
}
