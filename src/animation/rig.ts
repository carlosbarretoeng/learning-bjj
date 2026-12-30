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
export type GripChange = { from: Grips; to: Grips; t: number; flip: { from: Flips; to: Flips } }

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

export interface Frame {
  you: Pose
  opponent: Pose
}

const VECTORS = ['pelvis', 'spine', 'front', 'lFoot', 'rFoot', 'lElbow', 'rElbow', 'lKnee', 'rKnee'] as const

function mix(a: Pose, b: Pose, t: number, opponent?: Joints): Pose {
  const pose = { ...a }
  for (const key of VECTORS) pose[key] = lerp(a[key], b[key], t)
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

/** `time` runs from 0 to frames.length - 1, one unit per step. */
export function sample(frames: Frame[], time: number) {
  const i = Math.min(Math.max(Math.floor(time), 0), frames.length - 2)
  const raw = Math.min(Math.max(time - i, 0), 1)
  const t = raw * raw * (3 - 2 * raw)
  // Grips read the other body, so solve once without their grips and then for real.
  const loose = (pose: Pose): Pose => ({
    ...pose,
    lHand: typeof pose.lHand === 'string' ? pose.pelvis : pose.lHand,
    rHand: typeof pose.rHand === 'string' ? pose.pelvis : pose.rHand,
  })
  const draft = solve(mix(loose(frames[i].you), loose(frames[i + 1].you), t))
  const opponent = solve(mix(frames[i].opponent, frames[i + 1].opponent, t, draft))
  const you = solve(mix(frames[i].you, frames[i + 1].you, t, opponent), opponent)
  // What each hand holds at both ends of the step, so it can slide from one to the other.
  const held = (pose: Pose): Grips => ({
    l: typeof pose.lHand === 'string' ? pose.lHand : undefined,
    r: typeof pose.rHand === 'string' ? pose.rHand : undefined,
  })
  const flips = (pose: Pose): Flips => ({ l: pose.lFlip, r: pose.rFlip })
  const grips = (who: keyof Frame) => ({
    from: held(frames[i][who]),
    to: held(frames[i + 1][who]),
    t,
    flip: { from: flips(frames[i][who]), to: flips(frames[i + 1][who]) },
  })
  const angles = (who: keyof Frame) => {
    const at = (key: `${End}${'Twist' | 'Flex'}`) => {
      const from = frames[i][who][key] ?? 0
      return from + ((frames[i + 1][who][key] ?? 0) - from) * t
    }
    return Object.fromEntries(
      (['l', 'r', 'lFoot', 'rFoot'] as const).map((end) => [end, { twist: at(`${end}Twist`), flex: at(`${end}Flex`) }]),
    ) as Angles
  }
  return { you, opponent, angles: { you: angles('you'), opponent: angles('opponent') }, grips: { you: grips('you'), opponent: grips('opponent') } }
}
