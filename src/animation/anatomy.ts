/** How far a solved pose goes beyond what shoulders, elbows and torsos allow. */
import { add, length, scale, sub, type Joints, type Vec } from './rig'

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
]
const unit = (a: Vec): Vec => scale(a, 1 / (length(a) || 1))
const angle = (a: Vec, b: Vec) => (Math.acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b))))) * 180) / Math.PI

/** Rotates `v` by the shortest rotation that takes direction `from` onto `to`. */
function swing(v: Vec, from: Vec, to: Vec): Vec {
  const axis = cross(from, to)
  const c = Math.max(dot(from, to), -0.99)
  return add(add(scale(v, c), cross(axis, v)), scale(axis, dot(axis, v) / (1 + c)))
}

export const LIMITS = {
  /** Degrees the elbow can close. */
  flexion: 145,
  /** Degrees the upper arm can rotate on its own axis, either way. */
  rotation: 100,
  /** How much the upper arm may point behind the back, or across the chest (cosines). */
  behind: 0.6,
  across: 0.6,
}

export interface ArmAngles {
  flexion: number
  rotation: number
  behind: number
  across: number
}

export function armAngles(joints: Joints, side: 'l' | 'r'): ArmAngles {
  const spine = unit(sub(joints.chest, joints.pelvis))
  const left = unit(sub(joints.lShoulder, joints.rShoulder))
  const front = unit(cross(left, spine))
  const upper = unit(sub(joints[`${side}Elbow`], joints[`${side}Shoulder`]))
  const fore = unit(sub(joints[`${side}Wrist`], joints[`${side}Elbow`]))
  const flexion = angle(upper, fore)
  // With the arm hanging relaxed the elbow folds forwards; compare against that.
  const neutral = swing(front, scale(spine, -1), upper)
  const bendTo = sub(fore, scale(upper, dot(fore, upper)))
  const forward = sub(neutral, scale(upper, dot(neutral, upper)))
  return {
    flexion,
    rotation: flexion < 25 ? 0 : angle(bendTo, forward),
    behind: -dot(upper, front),
    across: -dot(upper, left) * (side === 'l' ? 1 : -1),
  }
}

/** Where the toes point and where the top of the foot faces. Toes always follow the knee. */
export function footAxes(joints: Joints, side: 'l' | 'r'): { toes: Vec; top: Vec } {
  const hip = joints[`${side}Hip`]
  const knee = joints[`${side}Knee`]
  const ankle = joints[`${side}Ankle`]
  const shin = unit(sub(ankle, knee))
  // Kneeling rests on the instep, toes trailing behind.
  if (knee[1] < 0.16 && ankle[1] < 0.16) return { toes: unit([shin[0], 0, shin[2]]), top: [0, -1, 0] }

  const leg = unit(sub(ankle, hip))
  const toKnee = sub(knee, hip)
  const kneecap = sub(toKnee, scale(leg, dot(toKnee, leg)))
  const forward = unit(sub(kneecap, scale(shin, dot(kneecap, shin))))
  // A planted foot lies flat on the mat.
  if (ankle[1] < 0.14) return { toes: unit([forward[0], 0, forward[2]]), top: [0, 1, 0] }
  return { toes: forward, top: scale(shin, -1) }
}

export const LEG_LIMITS = {
  /** Degrees between trunk and thigh when the hip is fully closed. */
  hip: 50,
  /** Degrees the knee can close. */
  knee: 150,
  /** How much the thigh may point behind the body, or across it (cosines). */
  behind: 0.35,
  across: 0.4,
}

export function legAngles(joints: Joints, side: 'l' | 'r') {
  const spine = unit(sub(joints.chest, joints.pelvis))
  const left = unit(sub(joints.lShoulder, joints.rShoulder))
  const front = unit(cross(left, spine))
  const thigh = unit(sub(joints[`${side}Knee`], joints[`${side}Hip`]))
  const shin = unit(sub(joints[`${side}Ankle`], joints[`${side}Knee`]))
  return {
    hip: angle(thigh, spine),
    knee: angle(thigh, shin),
    behind: -dot(thigh, front),
    across: -dot(thigh, left) * (side === 'l' ? 1 : -1),
  }
}

/** How deep an arm sinks into a torso: 0 outside, towards 1 at its centre line. */
export function armInTorso(arm: Joints, side: 'l' | 'r', body: Joints) {
  const spine = unit(sub(body.chest, body.pelvis))
  const left = unit(sub(body.lShoulder, body.rShoulder))
  const front = unit(cross(left, spine))
  // Upper arms start inside their own shoulder, so only their lower half counts.
  const bones = [
    [arm[`${side}Shoulder`], arm[`${side}Elbow`], arm === body ? 0.6 : 0],
    [arm[`${side}Elbow`], arm[`${side}Wrist`], 0],
  ] as const
  let depth = 0
  for (const [from, to, start] of bones) {
    for (let i = 0; i <= 10; i++) {
      const point = add(from, scale(sub(to, from), start + ((1 - start) * i) / 10))
      const offset = sub(point, body.pelvis)
      const up = dot(offset, spine)
      if (up < 0 || up > 0.5) continue
      depth = Math.max(depth, 1 - Math.hypot(dot(offset, left) / 0.18, dot(offset, front) / 0.13))
    }
  }
  return depth
}

type Capsule = [from: keyof Joints, to: keyof Joints, radius: number, name: string]
/** Rough volume of each body part. */
const VOLUME: Capsule[] = [
  ['pelvis', 'chest', 0.12, 'torso'],
  ['head', 'head', 0.09, 'head'],
  ...(['l', 'r'] as const).flatMap((s): Capsule[] => [
    [`${s}Hip`, `${s}Knee`, 0.08, 'thigh'],
    [`${s}Knee`, `${s}Ankle`, 0.05, 'shin'],
    [`${s}Shoulder`, `${s}Elbow`, 0.05, 'upperArm'],
    [`${s}Elbow`, `${s}Wrist`, 0.035, 'forearm'],
  ]),
]
/** Flesh gives a little before it looks like one body is inside the other. */
const SQUASH = 0.035

/** Total depth, in metres, by which parts of one body sink into the other. */
export function overlap(a: Joints, b: Joints) {
  let total = 0
  for (const [a0, a1, ra, na] of VOLUME) {
    for (const [b0, b1, rb, nb] of VOLUME) {
      // Gripping arms touch by design.
      if (na === 'forearm' && nb === 'forearm') continue
      let near = Infinity
      for (let i = 0; i <= 8; i++) {
        const p = add(a[a0], scale(sub(a[a1], a[a0]), i / 8))
        const along = sub(b[b1], b[b0])
        const t = Math.min(1, Math.max(0, dot(sub(p, b[b0]), along) / (dot(along, along) || 1)))
        near = Math.min(near, length(sub(p, add(b[b0], scale(along, t)))))
      }
      total += Math.max(0, ra + rb - SQUASH - near)
    }
  }
  return total
}
