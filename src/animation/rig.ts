/** Two-grappler rig: poses describe targets, joints are solved so limbs never stretch. */
export type Vec = [number, number, number]

export const LENGTHS = {
  spine: 0.5, neck: 0.22, shoulder: 0.19, hip: 0.12,
  upperArm: 0.3, forearm: 0.28, thigh: 0.42, shin: 0.42,
}

/** Distance from the gripped joint to the gripping wrist. */
export const GRIP = 0.085

export type Side = 'l' | 'r'
export type Limb = 'Shoulder' | 'Elbow' | 'Wrist' | 'Hip' | 'Knee' | 'Ankle'
export type Joint = 'pelvis' | 'chest' | 'head' | `${Side}${Limb}`
export type Joints = Record<Joint, Vec>
export type Grips = Partial<Record<Side, Joint>>
export type Flips = Partial<Record<Side, boolean>>
/** A fighter and their opponent as solved at one of the frames. */
export type Posed = { self: Joints; other: Joints }
export type GripChange = { from: Grips; to: Grips; t: number; flip: { from: Flips; to: Flips }; ends: Record<Side, [Posed, Posed]> }

/** A fixed point, or a joint of the opponent (a grip). */
export type Target = Vec | Joint

export interface Pose {
  pelvis: Vec
  spine: Vec
  front: Vec
  lHand: Target
  rHand: Target
  lFoot: Vec
  rFoot: Vec
  lElbow: Vec
  rElbow: Vec
  lKnee: Vec
  rKnee: Vec
  /** Hand rotation about the forearm and bend at the wrist, in degrees. */
  lTwist?: number
  rTwist?: number
  lFlex?: number
  rFlex?: number
  /** The same for the feet: toes in or out, and pointed or pulled up. */
  lFootTwist?: number
  rFootTwist?: number
  lFootFlex?: number
  rFootFlex?: number
  /** Put a gripping hand on the other side of the limb. */
  lFlip?: boolean
  rFlip?: boolean
  /** How high the hips swing on the way to the next step, so bodies roll over each other. */
  arc?: number
}

export type End = `${Side}${'' | 'Foot'}`

export type Angles = Record<End, { twist: number; flex: number }>

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
]
export const length = (a: Vec) => Math.hypot(...a)
const unit = (a: Vec): Vec => scale(a, 1 / (length(a) || 1))
export const lerp = (a: Vec, b: Vec, t: number): Vec => add(a, scale(sub(b, a), t))

/** Rotates `v` by the shortest rotation that takes direction `from` onto `to`. */
function swing(v: Vec, from: Vec, to: Vec): Vec {
  const axis = cross(from, to)
  const c = Math.max(dot(from, to), -0.99)
  return add(add(scale(v, c), cross(axis, v)), scale(axis, dot(axis, v) / (1 + c)))
}

/** Interpolates along an arc, so directions turn instead of shrinking through the middle. */
function turnTowards(a: Vec, b: Vec, t: number): Vec {
  const from = unit(a)
  const to = unit(b)
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(from, to))))
  const size = length(a) + (length(b) - length(a)) * t
  if (angle < 0.001) return scale(unit(lerp(from, to, t)), size)
  let side = sub(to, scale(from, dot(from, to)))
  // Opposite directions have no single arc: go over the top.
  if (length(side) < 0.001) side = sub([0, 1, 0], scale(from, from[1]))
  return scale(add(scale(from, Math.cos(angle * t)), scale(unit(side), Math.sin(angle * t))), size)
}

/** Two-bone inverse kinematics: returns the middle joint and the reachable end. */
function bend(root: Vec, target: Vec, a: number, b: number, pole: Vec): [Vec, Vec] {
  const delta = sub(target, root)
  const d = Math.min(Math.max(length(delta), Math.abs(a - b) + 1e-3), a + b - 1e-3)
  const dir = unit(delta)
  const x = (a * a - b * b + d * d) / (2 * d)
  const side = unit(sub(pole, scale(dir, dot(pole, dir))))
  const mid = add(root, add(scale(dir, x), scale(side, Math.sqrt(a * a - x * x))))
  return [mid, add(root, scale(dir, d))]
}

export function solve(pose: Pose, opponent?: Joints): Joints {
  const spine = unit(pose.spine)
  const right = unit(cross(pose.front, spine))
  const chest = add(pose.pelvis, scale(spine, LENGTHS.spine))
  const joints = { pelvis: pose.pelvis, chest, head: add(chest, scale(spine, LENGTHS.neck)) } as Joints

  for (const s of ['l', 'r'] as const) {
    const sign = s === 'l' ? -1 : 1
    const shoulder = add(chest, scale(right, sign * LENGTHS.shoulder))
    const hip = add(pose.pelvis, scale(right, sign * LENGTHS.hip))
    const hand = pose[`${s}Hand`]
    const goal = typeof hand === 'string' ? opponent![hand] : hand
    const [elbow, wrist] = bend(shoulder, goal, LENGTHS.upperArm, LENGTHS.forearm, pose[`${s}Elbow`])
    const [knee, ankle] = bend(hip, pose[`${s}Foot`], LENGTHS.thigh, LENGTHS.shin, pose[`${s}Knee`])
    Object.assign(joints, {
      [`${s}Shoulder`]: shoulder, [`${s}Elbow`]: elbow, [`${s}Wrist`]: wrist,
      [`${s}Hip`]: hip, [`${s}Knee`]: knee, [`${s}Ankle`]: ankle,
    })
  }
  return joints
}

export type Fighter = 'you' | 'opponent'

export interface Frame {
  you: Pose
  opponent: Pose
  /** An in-between pose that only guides the movement; it has no caption of its own. */
  tween?: boolean
}

/** How many captioned steps come before this frame: its own step, or the one a tween leads to. */
export const stepOf = (frames: Frame[], index: number) => frames.slice(0, index).filter((f) => !f.tween).length

/** Where a captioned step sits in the list of frames. */
export const frameOf = (frames: Frame[], step: number) => {
  const index = frames.findIndex((f, i) => !f.tween && stepOf(frames, i) === step)
  return index < 0 ? frames.length - 1 : index
}

/** Whether the movement passes through a frame without stopping. */
export const flows = (frames: Frame[], index: number) => Boolean(frames[index]?.tween) || FLOW.has(stepOf(frames, index))

const POINTS = ['pelvis', 'lFoot', 'rFoot'] as const
const DIRECTIONS = ['spine', 'front', 'lElbow', 'rElbow', 'lKnee', 'rKnee'] as const
const LIMBS = [
  ['lElbow', 'lShoulder', 'lWrist'], ['rElbow', 'rShoulder', 'rWrist'],
  ['lKnee', 'lHip', 'lAnkle'], ['rKnee', 'rHip', 'rAnkle'],
] as const
/** Steps the movement flows through without stopping: the roll is one motion. */
export const FLOW: ReadonlySet<number> = new Set([4])
/** A foot that changes place leaves the mat by this much on the way. */
const LIFT = 0.07

function mix(a: Pose, b: Pose, t: number, opponent?: Joints): Pose {
  const pose = { ...a }
  for (const key of POINTS) pose[key] = lerp(a[key], b[key], t)
  pose.pelvis = add(pose.pelvis, [0, Math.sin(Math.PI * t) * (a.arc ?? 0), 0])
  for (const key of DIRECTIONS) pose[key] = turnTowards(a[key], b[key], t)
  for (const key of ['lFoot', 'rFoot'] as const) {
    const travel = length(sub(b[key], a[key]))
    pose[key] = add(pose[key], [0, Math.sin(Math.PI * t) * LIFT * Math.min(travel * 4, 1), 0])
  }
  for (const key of ['lHand', 'rHand'] as const) {
    const at = (from: Pose, target: Target): Vec => {
      if (typeof target !== 'string') return target
      // Stop the wrist at the surface of the gripped limb, on the side of the gripper.
      const joint = opponent![target]
      const chest = add(from.pelvis, scale(unit(from.spine), LENGTHS.spine))
      return add(joint, scale(unit(sub(chest, joint)), GRIP))
    }
    pose[key] = lerp(at(a, a[key]), at(b, b[key]), t)
  }
  return pose
}

/**
 * Solves the pose between two steps. Elbows and knees swing from how they are bent at one end to
 * how they are bent at the other, instead of chasing a point that the limb may pass through.
 */
function between(a: Pose, b: Pose, t: number, opponent?: Joints): Joints {
  const pose = mix(a, b, t, opponent)
  const ends = [solve(mix(a, b, 0, opponent), opponent), solve(mix(a, b, 1, opponent), opponent)]
  const rough = solve(pose, opponent)
  for (const [key, root, end] of LIMBS) {
    const axis = unit(sub(rough[end], rough[root]))
    const [from, to] = ends.map((joints) => {
      const was = unit(sub(joints[end], joints[root]))
      const middle = sub(joints[`${key}` as Joint], joints[root])
      return swing(unit(sub(middle, scale(was, dot(middle, was)))), was, axis)
    })
    pose[key] = turnTowards(from, to, t)
  }
  // The mat is solid: an elbow or knee that would sink swivels up instead.
  let joints = solve(pose, opponent)
  for (const [key] of LIMBS) {
    for (let n = 0; n < 12 && joints[key][1] < 0.025; n++) {
      pose[key] = turnTowards(pose[key], [0, 1, 0], 0.15)
      joints = solve(pose, opponent)
    }
  }
  return joints
}

/** `time` runs from 0 to frames.length - 1, one unit per step. */
export function sample(frames: Frame[], time: number) {
  const i = Math.min(Math.max(Math.floor(time), 0), frames.length - 2)
  const raw = Math.min(Math.max(time - i, 0), 1)
  // Ease in and out of each step, keeping speed through the ones that flow.
  const enter = flows(frames, i) ? 1 : 0
  const leave = flows(frames, i + 1) ? 1 : 0
  const t = enter * raw * (1 - raw) ** 2 + raw * raw * (3 - 2 * raw) + leave * raw * raw * (raw - 1)
  // Grips read the other body, so solve once without their grips and then for real.
  const loose = (pose: Pose): Pose => ({
    ...pose,
    lHand: typeof pose.lHand === 'string' ? pose.pelvis : pose.lHand,
    rHand: typeof pose.rHand === 'string' ? pose.pelvis : pose.rHand,
  })
  const draft = between(loose(frames[i].you), loose(frames[i + 1].you), t)
  const opponent = between(frames[i].opponent, frames[i + 1].opponent, t, draft)
  const you = between(frames[i].you, frames[i + 1].you, t, opponent)
  // What each hand holds at both ends of the step, so it can slide from one to the other.
  const held = (pose: Pose): Grips => ({
    l: typeof pose.lHand === 'string' ? pose.lHand : undefined,
    r: typeof pose.rHand === 'string' ? pose.rHand : undefined,
  })
  const flips = (pose: Pose): Flips => ({ l: pose.lFlip, r: pose.rFlip })
  const grips = (who: Fighter) => ({
    from: held(frames[i][who]),
    to: held(frames[i + 1][who]),
    t,
    flip: { from: flips(frames[i][who]), to: flips(frames[i + 1][who]) },
    ends: { l: [posed(who, 'l', i), posed(who, 'l', i + 1)], r: [posed(who, 'r', i), posed(who, 'r', i + 1)] } as Record<Side, [Posed, Posed]>,
  })
  const angles = (who: Fighter) => {
    const at = (key: `${End}${'Twist' | 'Flex'}`) => {
      const from = frames[i][who][key] ?? 0
      return from + ((frames[i + 1][who][key] ?? 0) - from) * t
    }
    return Object.fromEntries(
      (['l', 'r', 'lFoot', 'rFoot'] as const).map((end) => [end, { twist: at(`${end}Twist`), flex: at(`${end}Flex`) }]),
    ) as Angles
  }
  /**
   * How a hand's side of the grip is decided: at the frame where it took hold, so that it keeps
   * it for as long as it holds the same thing. A free hand is decided at the frame itself.
   */
  const posed = (who: Fighter, side: Side, index: number): Posed => {
    const hold = (k: number) => frames[k][who][`${side}Hand`]
    let k = index
    while (k > 0 && typeof hold(k) === 'string' && hold(k - 1) === hold(k) && !frames[k - 1][who][`${side}Flip`] === !frames[k][who][`${side}Flip`]) k--
    const frame = frames[k]
    const rough = between(loose(frame.you), loose(frame.you), 0)
    const opp = between(frame.opponent, frame.opponent, 0, rough)
    const own = between(frame.you, frame.you, 0, opp)
    return who === 'you' ? { self: own, other: opp } : { self: opp, other: own }
  }
  return { you, opponent, angles: { you: angles('you'), opponent: angles('opponent') }, grips: { you: grips('you'), opponent: grips('opponent') } }
}

/** A new in-between frame, half way from frame `i` to the next, ready to be adjusted. */
export function tweenFrame(frames: Frame[], i: number): Frame {
  const solved = sample(frames, i + 0.5)
  const pose = (who: Fighter): Pose => {
    const a = frames[i][who]
    const b = frames[i + 1][who]
    const joints = solved[who]
    const round = (v: Vec) => v.map((x) => Math.round(x * 1000) / 1000) as Vec
    const bent = (root: Joint, middle: Joint, end: Joint) => round(sub(joints[middle], scale(add(joints[root], joints[end]), 0.5)))
    // A hand keeps its grip only if it holds the same thing on both sides; otherwise it is in transit.
    const hand = (side: Side) => (typeof a[`${side}Hand`] === 'string' && a[`${side}Hand`] === b[`${side}Hand`] ? a[`${side}Hand`] : round(joints[`${side}Wrist`]))
    const next: Pose = {
      pelvis: round(joints.pelvis),
      spine: round(sub(joints.chest, joints.pelvis)),
      front: round(turnTowards(a.front, b.front, 0.5)),
      lHand: hand('l'),
      rHand: hand('r'),
      lFoot: round(joints.lAnkle),
      rFoot: round(joints.rAnkle),
      lElbow: bent('lShoulder', 'lElbow', 'lWrist'),
      rElbow: bent('rShoulder', 'rElbow', 'rWrist'),
      lKnee: bent('lHip', 'lKnee', 'lAnkle'),
      rKnee: bent('rHip', 'rKnee', 'rAnkle'),
    }
    for (const key of ['lTwist', 'rTwist', 'lFlex', 'rFlex', 'lFootTwist', 'rFootTwist', 'lFootFlex', 'rFootFlex'] as const) {
      const angle = ((a[key] ?? 0) + (b[key] ?? 0)) / 2
      if (angle) next[key] = angle
    }
    if (a.lFlip) next.lFlip = true
    if (a.rFlip) next.rFlip = true
    return next
  }
  return { you: pose('you'), opponent: pose('opponent'), tween: true }
}
