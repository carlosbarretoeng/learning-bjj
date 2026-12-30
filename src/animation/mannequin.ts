import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { footAxes } from './anatomy'
import type { Angles, End, Posed, GripChange, Joint, Joints } from './rig'

export interface Look {
  /** The kimono, and the slightly different shade of its collar and cuffs. */
  gi: number
  trim: number
  belt: number
  skin: number
  hair: number
}

/** A woven cloth pattern, shared by every kimono, used as surface relief. */
function weave() {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? x % 4 : y % 4
      data.fill(90 + grain * 50, (y * size + x) * 4, (y * size + x) * 4 + 4)
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.repeat.set(5, 5)
  texture.needsUpdate = true
  return texture
}

const UP = new THREE.Vector3(0, 1, 0)

/** Muscular torso outline as [radius, height] from hips to neck: narrow waist, broad chest. */
const TORSO: [number, number][] = [
  [0.001, -0.09], [0.1, -0.065], [0.136, 0.02], [0.112, 0.15], [0.128, 0.27],
  [0.162, 0.39], [0.152, 0.48], [0.09, 0.545], [0.001, 0.57],
]

/** Radii from one joint to the next: loose sleeves and trousers, bare forearm ends and shins. */
const LIMBS = {
  sleeve: [0.068, 0.066, 0.061, 0.057, 0.052],
  lowerSleeve: [0.052, 0.052, 0.048, 0.043, 0.039],
  cuff: [0.055, 0.055, 0.051, 0.046, 0.042],
  wrist: [0.04, 0.046, 0.04, 0.031, 0.025],
  thigh: [0.1, 0.1, 0.089, 0.075, 0.063],
  trouser: [0.063, 0.062, 0.056, 0.049, 0.043],
  hem: [0.066, 0.065, 0.059, 0.052, 0.046],
  ankle: [0.049, 0.062, 0.05, 0.036, 0.029],
}
/** Thickness of the limb being held, by the joint the grip is aimed at. */
const radiusAt = (joint: Joint) => (joint.endsWith('Wrist') ? 0.036 : 0.054)

/** Largest angle between forearm and hand. */
const WRIST_LIMIT = Math.PI / 4

const vec = (joints: Joints, name: Joint) => new THREE.Vector3(...joints[name])
/** Orients an object so that its local y and z follow the given directions. */
function aim(object: THREE.Object3D, y: THREE.Vector3, z: THREE.Vector3) {
  const forward = z.clone().addScaledVector(y, -z.dot(y)).normalize()
  object.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(forward), y, forward))
}

/** Radius at `t` (0 to 1) along a bone, from its evenly spaced profile. */
function radiusOf(profile: number[], t: number) {
  const x = THREE.MathUtils.clamp(t, 0, 1) * (profile.length - 1)
  const i = Math.min(Math.floor(x), profile.length - 2)
  return THREE.MathUtils.lerp(profile[i], profile[i + 1], x - i)
}

const RINGS = 40
const SIDES = 24

/**
 * Part of an arm or leg as one continuous surface that bends smoothly at the middle joint.
 * `span` runs from 0 at the root, through 1 at the middle joint, to 2 at the end.
 */
function sweep(scene: THREE.Scene, joints: readonly [Joint, Joint, Joint], profiles: [number[], number[]], span: [number, number], material: THREE.Material, creases: number) {
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(RINGS * (SIDES + 1) * 3), 3)
  const normals = new THREE.BufferAttribute(new Float32Array(RINGS * (SIDES + 1) * 3), 3)
  const uv = new Float32Array(RINGS * (SIDES + 1) * 2)
  const index: number[] = []
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j <= SIDES; j++) {
      const n = i * (SIDES + 1) + j
      uv.set([j / SIDES, (THREE.MathUtils.lerp(...span, i / (RINGS - 1)) * 0.3) / 0.25], n * 2)
      if (i < RINGS - 1 && j < SIDES) index.push(n, n + 1, n + SIDES + 1, n + 1, n + SIDES + 2, n + SIDES + 1)
    }
  }
  geometry.setAttribute('position', positions)
  geometry.setAttribute('normal', normals)
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geometry.setIndex(index)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false // its vertices move every frame
  scene.add(mesh)

  return (solved: Joints) => {
    const [a, b, c] = joints.map((name) => vec(solved, name))
    const upper = b.clone().sub(a)
    const lower = c.clone().sub(b)
    const first = upper.length()
    const second = lower.length()
    upper.normalize()
    lower.normalize()
    // Within this distance of the middle joint the path is a curve instead of a corner.
    const round = Math.min(0.085, first * 0.4, second * 0.4)
    const enter = 1 - round / first
    const leave = 1 + round / second
    const curve = new THREE.QuadraticBezierCurve3(b.clone().addScaledVector(upper, -round), b, b.clone().addScaledVector(lower, round))
    const path = (t: number) => {
      if (t > enter && t < leave) return curve.getPoint((t - enter) / (leave - enter))
      return t <= 1 ? a.clone().addScaledVector(upper, t * first) : b.clone().addScaledVector(lower, (t - 1) * second)
    }
    let previous = upper.clone()
    const side = new THREE.Vector3(0, 0, 1).cross(upper)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).cross(upper)
    side.normalize()
    for (let i = 0; i < RINGS; i++) {
      const t = THREE.MathUtils.lerp(...span, i / (RINGS - 1))
      const centre = path(t)
      const tangent = path(Math.min(t + 0.004, 2)).sub(path(Math.max(t - 0.004, 0))).normalize()
      side.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(previous, tangent))
      previous = tangent
      const other = tangent.clone().cross(side)
      const radius = t <= 1 ? radiusOf(profiles[0], t) : radiusOf(profiles[1], t - 1)
      // Cloth gathers where the joint bends and, a little, along the whole limb.
      const gather = Math.exp(-(((t - 1) / 0.28) ** 2))
      for (let j = 0; j <= SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2
        const fold = 1 + creases * (0.075 * gather * Math.sin(t * 34 + Math.sin(angle * 2) * 1.7) + 0.022 * Math.sin(t * 13 + angle * 3))
        const out = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(other, Math.sin(angle))
        const n = i * (SIDES + 1) + j
        normals.setXYZ(n, out.x, out.y, out.z)
        out.multiplyScalar(radius * fold).add(centre)
        positions.setXYZ(n, out.x, out.y, out.z)
      }
    }
    positions.needsUpdate = true
    // Folds only read if the normals follow them.
    if (creases) geometry.computeVertexNormals()
    else normals.needsUpdate = true
  }
}

/** Builds one grappler and returns the function that moves it to a pose. */
export function mannequin(scene: THREE.Scene, look: Look) {
  const cloth = weave()
  const paint = (color: number, roughness: number, bumpMap: THREE.Texture | null = null) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, bumpMap, bumpScale: 1.2, side: THREE.DoubleSide })
  const materials = {
    gi: paint(look.gi, 0.86, cloth),
    trim: paint(look.trim, 0.8, cloth),
    belt: paint(look.belt, 0.75, cloth),
    skin: paint(look.skin, 0.62),
    hair: paint(look.hair, 0.9),
  }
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

  const limbs = (['l', 'r'] as const).flatMap((s) => {
    const arm = [`${s}Shoulder`, `${s}Elbow`, `${s}Wrist`] as const
    const leg = [`${s}Hip`, `${s}Knee`, `${s}Ankle`] as const
    return [
      sweep(scene, arm, [LIMBS.sleeve, LIMBS.lowerSleeve], [0, 1.84], materials.gi, 1),
      sweep(scene, arm, [LIMBS.sleeve, LIMBS.cuff], [1.74, 1.85], materials.trim, 0),
      sweep(scene, arm, [LIMBS.sleeve, LIMBS.wrist], [1.82, 2], materials.skin, 0),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.trouser], [0, 1.8], materials.gi, 1),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.hem], [1.73, 1.81], materials.trim, 0),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.ankle], [1.78, 2], materials.skin, 0),
    ]
  })
  // Rounds off where each limb leaves the trunk.
  const roots = (['l', 'r'] as const).flatMap((s) => [
    { joint: `${s}Shoulder` as const, part: ball(materials.gi, [0.066, 0.066, 0.066]) },
    { joint: `${s}Hip` as const, part: ball(materials.gi, [0.098, 0.098, 0.098]) },
  ])

  // Torso in its own frame: x to the grappler's left, y up the spine, z forward.
  const torso = new THREE.Group()
  scene.add(torso)
  const outline = TORSO.map(([r, y]) => new THREE.Vector2(r, y))
  const trunk = mesh(new THREE.LatheGeometry(outline, 32), materials.gi, torso)
  trunk.scale.set(1.18, 1, 0.76)
  ball(materials.gi, [0.158, 0.085, 0.103], torso).position.y = -0.03
  for (const side of [-1, 1]) {
    // Shoulder cap and the slope up to the neck.
    ball(materials.gi, [0.066, 0.058, 0.064], torso).position.set(side * 0.166, 0.47, 0)
    const trapezius = mesh(new THREE.CapsuleGeometry(0.048, 0.12, 6, 12), materials.gi, torso)
    trapezius.position.set(side * 0.085, 0.505, -0.012)
    trapezius.rotation.z = side * 1.2
  }

  /** A point just outside the jacket at height `y`, `x` to the side, in front (1) or behind (-1). */
  const onChest = (x: number, y: number, face = 1) => {
    let i = TORSO.findIndex(([, h]) => h > y)
    i = THREE.MathUtils.clamp(i, 1, TORSO.length - 1)
    const [r0, y0] = TORSO[i - 1]
    const [r1, y1] = TORSO[i]
    const r = THREE.MathUtils.lerp(r0, r1, (y - y0) / (y1 - y0))
    const across = Math.min(Math.abs(x) / (r * 1.18), 0.98)
    return new THREE.Vector3(x, y, face * (r * 0.76 * Math.sqrt(1 - across * across) + 0.006))
  }
  const band = (points: THREE.Vector3[], radius: number, material: THREE.Material) =>
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, radius, 8), material, torso)
  // The collar: from behind the neck, down over the chest, one side closing over the other.
  for (const side of [-1, 1]) {
    const lift = side === 1 ? 0.006 : 0
    const points = [[0.062, 0.535], [0.07, 0.47], [0.055, 0.39], [0.028, 0.3], [-0.012, 0.21], [-0.055, 0.13]]
    band(points.map(([x, y]) => onChest(side * x, y).add(new THREE.Vector3(0, 0, lift))), 0.016, materials.trim)
  }
  band([new THREE.Vector3(-0.062, 0.535, 0.045), new THREE.Vector3(0, 0.555, -0.062), new THREE.Vector3(0.062, 0.535, 0.045)], 0.017, materials.trim)

  // The jacket's skirt flares out below the belt.
  const skirt = mesh(new THREE.CylinderGeometry(0.14, 0.162, 0.13, 32, 1, true), materials.gi, torso)
  skirt.position.y = 0.04
  skirt.scale.set(1.18, 1, 0.8)
  const belt = mesh(new THREE.CylinderGeometry(0.143, 0.148, 0.052, 32, 1, true), materials.belt, torso)
  belt.position.y = 0.105
  belt.scale.set(1.19, 1, 0.82)
  mesh(new RoundedBoxGeometry(0.06, 0.045, 0.035, 2, 0.012), materials.belt, torso).position.set(0, 0.105, 0.128)
  for (const side of [-1, 1]) {
    const tail = mesh(new RoundedBoxGeometry(0.036, 0.135, 0.012, 2, 0.005), materials.belt, torso)
    tail.position.set(side * 0.03, 0.038, 0.142)
    tail.rotation.z = side * 0.28
  }

  const neck = mesh(new THREE.CylinderGeometry(0.048, 0.06, 0.13, 20), materials.skin, torso)
  neck.position.y = 0.57
  // A smooth, faceless head, slightly narrower at the chin, with short hair.
  ball(materials.skin, [0.086, 0.108, 0.098], torso).position.y = 0.69
  ball(materials.skin, [0.062, 0.062, 0.072], torso).position.set(0, 0.645, 0.022)
  const hair = mesh(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), materials.hair, torso)
  hair.scale.set(0.091, 0.113, 0.104)
  hair.position.set(0, 0.695, -0.004)
  hair.rotation.x = -0.55
  for (const side of [-1, 1]) ball(materials.skin, [0.014, 0.026, 0.018], torso).position.set(side * 0.086, 0.682, 0)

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

    for (const limb of limbs) limb(joints)
    for (const { joint, part } of roots) part.position.copy(at(joint))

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
