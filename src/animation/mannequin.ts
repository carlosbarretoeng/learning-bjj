import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { footAxes } from './anatomy'
import type { Angles, End, Posed, GripChange, Joint, Joints } from './rig'

export interface Look {
  shirt: number
  shorts: number
  skin: number
}

const UP = new THREE.Vector3(0, 1, 0)

/** Muscular torso outline as [radius, height] from hips to neck: narrow waist, broad chest. */
const TORSO: [number, number][] = [
  [0.001, -0.09], [0.1, -0.065], [0.136, 0.02], [0.112, 0.15], [0.128, 0.27],
  [0.162, 0.39], [0.152, 0.48], [0.09, 0.545], [0.001, 0.57],
]

/** Limb radii from one joint to the next, giving each muscle its bulge. */
const MUSCLES = {
  upperArm: [0.058, 0.064, 0.06, 0.05, 0.041],
  forearm: [0.04, 0.05, 0.043, 0.032, 0.025],
  thigh: [0.092, 0.097, 0.084, 0.067, 0.05],
  shin: [0.049, 0.064, 0.052, 0.035, 0.029],
}
/** Thickness of the limb being held, by the joint the grip is aimed at. */
const radiusAt = (joint: Joint) => (joint.endsWith('Wrist') ? 0.03 : 0.048)

/** Largest angle between forearm and hand. */
const WRIST_LIMIT = Math.PI / 4

const vec = (joints: Joints, name: Joint) => new THREE.Vector3(...joints[name])
/** Orients an object so that its local y and z follow the given directions. */
function aim(object: THREE.Object3D, y: THREE.Vector3, z: THREE.Vector3) {
  const forward = z.clone().addScaledVector(y, -z.dot(y)).normalize()
  object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(forward), y, forward))
}

/** Builds one grappler and returns the function that moves it to a pose. */
export function mannequin(scene: THREE.Scene, look: Look) {
  const paint = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.08, side: THREE.DoubleSide })
  const materials = { shirt: paint(look.shirt), shorts: paint(look.shorts), skin: paint(look.skin) }
  const sphere = new THREE.SphereGeometry(1, 24, 18)

  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = scene) => {
    const part = new THREE.Mesh(geometry, material)
    part.castShadow = part.receiveShadow = true
    parent.add(part)
    return part
  }
  const ball = (material: THREE.Material, size: [number, number, number], parent: THREE.Object3D = scene) => {
    const part = mesh(sphere, material, parent)
    part.scale.set(...size)
    return part
  }

  /** Part of a bone (0 = from, 1 = to), shaped by its muscle profile. */
  const segment = (from: Joint, to: Joint, muscle: number[], material: THREE.Material, span: [number, number] = [0, 1]) => {
    // Sample the profile over the covered span, so sleeves and shorts follow the muscle under them.
    const radius = (t: number) => {
      const x = t * (muscle.length - 1)
      const i = Math.min(Math.floor(x), muscle.length - 2)
      return THREE.MathUtils.lerp(muscle[i], muscle[i + 1], x - i)
    }
    const outline = Array.from({ length: 13 }, (_, i) => new THREE.Vector2(radius(THREE.MathUtils.lerp(...span, i / 12)), i / 12))
    const r = outline[0].x
    return { from, to, span, tube: mesh(new THREE.LatheGeometry(outline, 24), material), cap: ball(material, [r, r, r]) }
  }

  // Short sleeves would hide the grips, so: long rash guard, shorts above the knee.
  const segments = (['l', 'r'] as const).flatMap((s) => [
    segment(`${s}Shoulder`, `${s}Elbow`, MUSCLES.upperArm, materials.shirt),
    segment(`${s}Elbow`, `${s}Wrist`, MUSCLES.forearm, materials.shirt),
    segment(`${s}Hip`, `${s}Knee`, MUSCLES.thigh, materials.shorts, [0, 0.75]),
    segment(`${s}Hip`, `${s}Knee`, MUSCLES.thigh, materials.skin, [0.72, 1]),
    segment(`${s}Knee`, `${s}Ankle`, MUSCLES.shin, materials.skin),
  ])

  // Torso in its own frame: x to the grappler's left, y up the spine, z forward.
  const torso = new THREE.Group()
  scene.add(torso)
  const trunk = mesh(new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), 32), materials.shirt, torso)
  trunk.scale.set(1.14, 1, 0.72)
  const waist = mesh(new THREE.CylinderGeometry(0.128, 0.14, 0.13, 32, 1, true), materials.shorts, torso)
  waist.position.y = 0.025
  waist.scale.set(1.16, 1, 0.76)
  ball(materials.shorts, [0.152, 0.075, 0.098], torso).position.y = -0.035
  for (const side of [-1, 1]) {
    // Shoulder cap and the slope up to the neck.
    ball(materials.shirt, [0.068, 0.062, 0.062], torso).position.set(side * 0.172, 0.478, 0)
    const trapezius = mesh(new THREE.CapsuleGeometry(0.046, 0.12, 6, 12), materials.shirt, torso)
    trapezius.position.set(side * 0.085, 0.51, -0.012)
    trapezius.rotation.z = side * 1.2
  }

  const neck = mesh(new THREE.CylinderGeometry(0.05, 0.064, 0.13, 20), materials.skin, torso)
  neck.position.y = 0.57
  // A smooth, faceless head, slightly narrower at the chin.
  ball(materials.skin, [0.086, 0.108, 0.098], torso).position.y = 0.69
  ball(materials.skin, [0.062, 0.062, 0.072], torso).position.set(0, 0.645, 0.022)

  const capsule = (radius: number, size: number, material: THREE.Material, parent: THREE.Object3D) =>
    mesh(new THREE.CapsuleGeometry(radius, size, 4, 10), material, parent)

  // Hand frame: y along the fingers, z out of the back of the hand, origin at the wrist.
  const hand = () => {
    const group = new THREE.Group()
    scene.add(group)
    const palm = mesh(new RoundedBoxGeometry(0.078, 0.085, 0.028, 3, 0.013), materials.skin, group)
    palm.position.y = 0.045
    // Four fingers and a thumb, each a chain of capsules that can curl.
    const digit = (parent: THREE.Object3D, lengths: number[], radius: number) =>
      lengths.map((size) => {
        const joint = new THREE.Group()
        parent.add(joint)
        capsule(radius, size, materials.skin, joint).position.y = size / 2
        const tip = new THREE.Group()
        tip.position.y = size
        joint.add(tip)
        parent = tip
        return joint
      })
    const fingers = [0.03, 0.035, 0.033, 0.026].map((size, i) => {
      const root = new THREE.Group()
      root.position.set(-0.029 + i * 0.0195, 0.086, 0)
      group.add(root)
      return digit(root, [size, size * 0.75, size * 0.6], 0.0095)
    })
    const root = new THREE.Group()
    group.add(root)
    const thumb = digit(root, [0.035, 0.028], 0.012)
    return { group, fingers, root, thumb }
  }

  // Foot frame: y towards the toes, z out of the top of the foot, origin at the ankle.
  const foot = (side: number) => {
    const group = new THREE.Group()
    scene.add(group)
    ball(materials.skin, [0.036, 0.042, 0.036], group).position.set(0, -0.012, -0.018)
    const arch = mesh(new RoundedBoxGeometry(0.078, 0.135, 0.042, 3, 0.02), materials.skin, group)
    arch.position.set(0, 0.055, -0.028)
    arch.rotation.x = -0.1
    const ballOfFoot = mesh(new RoundedBoxGeometry(0.096, 0.055, 0.03, 3, 0.014), materials.skin, group)
    ballOfFoot.position.set(0, 0.128, -0.038)
    // Big toe on the inner side, then smaller and shorter towards the outside.
    for (let i = 0; i < 5; i++) {
      const radius = i === 0 ? 0.014 : 0.0105 - i * 0.0008
      const toe = capsule(radius, i === 0 ? 0.026 : 0.022 - i * 0.002, materials.skin, group)
      toe.position.set(side * (-0.033 + i * 0.018), 0.17 - i * 0.006, -0.04)
    }
    return group
  }

  const extremities = (['l', 'r'] as const).map((s) => ({ s, hand: hand(), foot: foot(s === 'l' ? -1 : 1) }))

  return (solved: Joints, opponent: Joints, grips: GripChange, angles: Angles) => {
    const joints = { ...solved }
    const at = (name: Joint) => vec(joints, name)

    const spine = at('chest').sub(at('pelvis')).normalize()
    const left = at('lShoulder').sub(at('rShoulder')).normalize()
    const front = left.clone().cross(spine).normalize()
    torso.position.copy(at('pelvis'))
    torso.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, spine, front))

    for (const { s, hand } of extremities) {
      const wrist = at(`${s}Wrist`)
      const forearm = wrist.clone().sub(at(`${s}Elbow`)).normalize()
      /**
       * Turns a direction chosen at a frame into the same one now: first with the trunk, which may
       * have rolled over, then the rest of the way the limb itself has moved.
       */
      const carry = (body: Joints, was: THREE.Vector3, is: THREE.Vector3) => {
        const trunk = (joints: Joints) => {
          const y = vec(joints, 'chest').sub(vec(joints, 'pelvis')).normalize()
          const x = vec(joints, 'lShoulder').sub(vec(joints, 'rShoulder')).normalize()
          return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y).normalize()))
        }
        const rolled = trunk(solved).multiply(trunk(body).invert())
        const turned = was.clone().applyQuaternion(rolled)
        // Near a half turn the leftover rotation has no defined side, so it fades out.
        const rest = new THREE.Quaternion().setFromUnitVectors(turned, is)
        const fade = 1 - THREE.MathUtils.smoothstep(turned.angleTo(is), 1.6, 2.4)
        return new THREE.Quaternion().slerp(rest, fade).multiply(rolled)
      }

      /** The held limb: which way it runs and where the hand closes on it. */
      const limb = (held: Joint, body: Joints) => {
        // Hold the forearm just above the wrist, or the arm just above the elbow.
        const arm = held[0] as 'l' | 'r'
        const towards = held.endsWith('Wrist') ? `${arm}Elbow` : `${arm}Shoulder`
        const axis = vec(body, towards as Joint).sub(vec(body, held)).normalize()
        // Higher up at the elbow, clear of the forearm folding there.
        return { axis, centre: vec(body, held).addScaledVector(axis, held.endsWith('Wrist') ? 0.04 : 0.08) }
      }

      /**
       * Where the hand goes when it holds `held`, or when it is free. The side of the limb is
       * chosen at the frame (`end`), never on the way: choosing while moving makes the hand jump.
       */
      const place = (held: Joint | undefined, flip: boolean | undefined, end: Posed) => {
        const elbow = vec(end.self, `${s}Elbow`)
        const reached = vec(end.self, `${s}Wrist`)
        const lower = reached.clone().sub(elbow).normalize()
        if (!held) {
          // Chosen at the frame too, then carried by the forearm.
          aim(hand.group, lower, Math.abs(lower.y) > 0.9 ? front : UP)
          const carried = carry(end.self, lower, forearm).multiply(hand.group.quaternion)
          return { position: wrist.clone(), turn: carried }
        }
        const then = limb(held, end.other)
        /**
         * The two ways of laying the hand on the limb: the forearm arrives along a tangent, from
         * one side or the other, so it never has to pass through what it is holding.
         */
        const radius = radiusAt(held) + 0.016
        const lay = (limbNow: ReturnType<typeof limb>, from: THREE.Vector3, side: number) => {
          const out = from.clone().sub(limbNow.centre)
          out.addScaledVector(limbNow.axis, -out.dot(limbNow.axis))
          const distance = Math.max(out.length(), radius * 1.05)
          out.normalize()
          const across = limbNow.axis.clone().cross(out)
          const angle = Math.acos(radius / distance)
          const away = out.multiplyScalar(Math.cos(angle)).addScaledVector(across, side * Math.sin(angle))
          const contact = limbNow.centre.clone().addScaledVector(away, radius)
          const fingers = contact.clone().sub(from)
          fingers.addScaledVector(limbNow.axis, -fingers.dot(limbNow.axis)).normalize()
          return { away, fingers, position: contact.addScaledVector(fingers, -0.045) }
        }
        // Either side would do; take the one that twists the forearm least.
        // Untwisted, the thumb points the way the elbow folds (towards the shoulder).
        const thumbUp = vec(end.self, `${s}Shoulder`).sub(elbow)
        thumbUp.addScaledVector(lower, -thumbUp.dot(lower)).normalize()
        const reach = reached.clone().sub(then.centre).normalize()
        const score = (side: number) => {
          const { away, fingers } = lay(then, elbow, side)
          const thumb = fingers.clone().cross(away).multiplyScalar(s === 'r' ? -1 : 1)
          return thumb.dot(thumbUp) + 0.4 * away.dot(reach)
        }
        const side = (score(1) >= score(-1) ? 1 : -1) * (flip ? -1 : 1)

        const { away, fingers, position } = lay(limb(held, opponent), at(`${s}Elbow`), side)
        hand.group.position.copy(position)
        // Keep the wrist within a bend a real one can make.
        const arrival = hand.group.position.clone().sub(at(`${s}Elbow`)).normalize()
        const bend = arrival.angleTo(fingers)
        if (bend > WRIST_LIMIT) {
          fingers.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(fingers, arrival).slerp(new THREE.Quaternion(), WRIST_LIMIT / bend))
        }
        aim(hand.group, fingers, away)
        return { position: hand.group.position.clone(), turn: hand.group.quaternion.clone() }
      }
      const before = place(grips.from[s], grips.flip.from[s], grips.ends[s][0])
      const after = place(grips.to[s], grips.flip.to[s], grips.ends[s][1])
      hand.group.position.copy(before.position).lerp(after.position, grips.t)
      // Changing grip, the hand goes around the arm it holds, never through it.
      const target = grips.to[s] ?? grips.from[s]
      if (target && grips.from[s] !== grips.to[s]) {
        const clearance = 0.06 + 0.07 * Math.sin(Math.PI * grips.t)
        const arm = target[0] as 'l' | 'r'
        const line = new THREE.Line3()
        for (const [a, b] of [[`${arm}Shoulder`, `${arm}Elbow`], [`${arm}Elbow`, `${arm}Wrist`]] as const) {
          line.set(vec(opponent, a), vec(opponent, b))
          const nearest = line.closestPointToPoint(hand.group.position, true, new THREE.Vector3())
          const off = hand.group.position.clone().sub(nearest)
          if (off.length() >= clearance) continue
          if (off.lengthSq() < 1e-6) off.copy(UP)
          hand.group.position.copy(nearest).addScaledVector(off.normalize(), clearance)
        }
      }
      hand.group.quaternion.copy(before.turn).slerp(after.turn, grips.t)
      // The forearm is drawn to where the hand actually is.
      joints[`${s}Wrist`] = hand.group.position.toArray()
      const held = grips.t < 0.5 ? grips.from[s] : grips.to[s]
      // Adjustments from the pose editor; mirrored so the same button does the same on both hands.
      const mirror = s === 'l' ? -1 : 1
      hand.group.rotateY(mirror * THREE.MathUtils.degToRad(angles[s].twist))
      hand.group.rotateX(-THREE.MathUtils.degToRad(angles[s].flex))
      // Holding hands close around the limb; free hands stay relaxed.
      // How closed the hand is, easing between holding and free.
      const closed = (grips.from[s] ? 1 - grips.t : 0) + (grips.to[s] ? grips.t : 0)
      const bends = [0.2, 0.3, 0.25].map((open, i) => THREE.MathUtils.lerp(open, [0.75, 0.85, 0.7][i], closed))
      for (const finger of hand.fingers) finger.forEach((joint, i) => (joint.rotation.x = -bends[i]))
      // Which side the thumb is on depends only on which hand it is.
      const thumbSide = s === 'r' ? -1 : 1
      // Holding: the thumb goes down the near side of the limb and under it, facing the fingers.
      hand.root.position.set(thumbSide * 0.032, held ? 0.01 : 0.022, held ? -0.012 : -0.004)
      const base = held ? new THREE.Vector3(thumbSide * 0.15, -0.35, -0.92) : new THREE.Vector3(thumbSide * 0.6, 0.76, -0.25)
      const tip = held ? new THREE.Vector3(-thumbSide * 0.15, 0.6, -0.78) : new THREE.Vector3(thumbSide * 0.35, 0.9, -0.28)
      const first = new THREE.Quaternion().setFromUnitVectors(UP, base.normalize())
      hand.thumb[0].quaternion.copy(first)
      hand.thumb[1].quaternion.copy(first.invert().multiply(new THREE.Quaternion().setFromUnitVectors(UP, tip.normalize())))
    }

    for (const { from, to, span, tube, cap } of segments) {
      const start = at(from).lerp(at(to), span[0])
      const direction = at(from).lerp(at(to), span[1]).sub(start)
      tube.position.copy(start) // the profile starts at its origin
      tube.scale.y = direction.length()
      tube.quaternion.setFromUnitVectors(UP, direction.normalize())
      cap?.position.copy(start)
    }

    for (const { s, foot } of extremities) {
      const { toes, top } = footAxes(joints, s)
      foot.position.copy(at(`${s}Ankle`))
      aim(foot, new THREE.Vector3(...toes), new THREE.Vector3(...top))
      foot.rotateZ((s === 'l' ? -1 : 1) * THREE.MathUtils.degToRad(angles[`${s}Foot`].twist))
      foot.rotateX(-THREE.MathUtils.degToRad(angles[`${s}Foot`].flex))
    }
    // The editor aligns its rings with these.
    return Object.fromEntries(
      extremities.flatMap(({ s, hand, foot }) => [[s, hand.group.quaternion], [`${s}Foot`, foot.quaternion]]),
    ) as Record<End, THREE.Quaternion>
  }
}
