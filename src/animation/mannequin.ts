import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { footAxes } from './anatomy'
import { FINGERS, KNUCKLES, beltGeometry, digitGeometry, footGeometry, jacketGeometry, SHOULDERS, collarGeometry, sleeveGeometry, onJacket, palmGeometry, skinned, skirtGeometry } from './flesh'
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
  texture.repeat.set(6, 6)
  texture.needsUpdate = true
  return texture
}

const UP = new THREE.Vector3(0, 1, 0)

/** Parallel rows of stitching, as surface relief; `along` picks which way they run. */
function stitches(along: 'u' | 'v') {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const across = along === 'v' ? x : y
      const run = along === 'v' ? y : x
      // A dashed groove every few texels.
      data.fill(across % 13 < 3 && run % 6 < 4 ? 60 : 170, (y * size + x) * 4, (y * size + x) * 4 + 4)
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Radii from one joint to the next: loose sleeves and trousers, bare forearm ends and shins. */
const LIMBS = {
  sleeve: [0.03, 0.038, 0.061, 0.064, 0.063],
  cuff: [0.067, 0.069, 0.066, 0.062, 0.059],
  knee: [0.077, 0.076, 0.069, 0.061, 0.055],
  kneeTop: [0.114, 0.113, 0.102, 0.089, 0.078],
  wrist: [0.04, 0.046, 0.04, 0.031, 0.025],
  thigh: [0.11, 0.11, 0.099, 0.086, 0.075],
  trouser: [0.074, 0.073, 0.066, 0.058, 0.052],
  hem: [0.077, 0.076, 0.07, 0.062, 0.056],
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
    const side = new THREE.Vector3(0, 0, 1).cross(upper)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).cross(upper)
    side.normalize()
    const turn = new THREE.Quaternion().setFromUnitVectors(upper, lower)

    // A tube bent around the middle joint would fold through itself. Instead each half is straight
    // and, where it reaches that joint, closed by a dome of the same radius: the two domes make one
    // ball, round at any angle.
    const joint = radiusOf(profiles[0], 1)
    const bends = span[0] < 1 && span[1] > 1
    const ring = (i: number, centre: THREE.Vector3, axis: THREE.Vector3, across: THREE.Vector3, radius: number, lean: number, t: number) => {
      const other = axis.clone().cross(across)
      for (let j = 0; j <= SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2
        // Slack cloth along the limb, smoothed out where the halves meet.
        const fold = 1 + creases * 0.022 * Math.sin(t * 13 + angle * 3) * (1 - Math.exp(-(((t - 1) / 0.28) ** 2)))
        const out = across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(other, Math.sin(angle))
        const n = i * (SIDES + 1) + j
        const normal = out.clone().multiplyScalar(Math.cos(lean)).addScaledVector(axis, Math.sin(lean))
        normals.setXYZ(n, normal.x, normal.y, normal.z)
        out.multiplyScalar(radius * fold).add(centre)
        positions.setXYZ(n, out.x, out.y, out.z)
      }
    }
    const straight = (i: number, t: number) => {
      const axis = t <= 1 ? upper : lower
      const across = t <= 1 ? side : side.clone().applyQuaternion(turn)
      const centre = t <= 1 ? a.clone().addScaledVector(upper, t * first) : b.clone().addScaledVector(lower, (t - 1) * second)
      ring(i, centre, axis, across, t <= 1 ? radiusOf(profiles[0], t) : radiusOf(profiles[1], t - 1), 0, t)
    }
    // `lean` goes from the ball's equator (0) to a pole, forwards on the first half, back on the second.
    const dome = (i: number, lean: number, axis: THREE.Vector3, across: THREE.Vector3) =>
      ring(i, b.clone().addScaledVector(axis, joint * Math.sin(lean)), axis, across, joint * Math.cos(lean), lean, 1)

    if (!bends) {
      for (let i = 0; i < RINGS; i++) straight(i, THREE.MathUtils.lerp(...span, i / (RINGS - 1)))
    } else {
      const half = RINGS / 2
      const domed = 8
      const length = half - domed
      for (let i = 0; i < length; i++) {
        straight(i, THREE.MathUtils.lerp(span[0], 1, i / (length - 1)))
        straight(half + domed + i, THREE.MathUtils.lerp(1, span[1], i / (length - 1)))
      }
      // The two poles are points, so the band joining one half to the other has no area.
      for (let k = 0; k < domed; k++) {
        const lean = ((k + 1) / domed) * (Math.PI / 2)
        dome(length + k, lean, upper, side)
        dome(half + domed - 1 - k, -lean, lower, side.clone().applyQuaternion(turn))
      }
    }
    positions.needsUpdate = true
    normals.needsUpdate = true
  }
}

/** The cloth of one arm: picks the sleeve made for how bent it is and lays it over the joints. */
function sleeve(scene: THREE.Scene, joints: readonly [Joint, Joint, Joint], material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  scene.add(mesh)
  return (solved: Joints) => {
    const [a, b, c] = joints.map((name) => vec(solved, name))
    const upper = b.clone().sub(a)
    const lower = c.clone().sub(b)
    const x = upper.clone().normalize()
    const y = lower.clone().addScaledVector(x, -lower.dot(x))
    // A straight arm has no bending side: any one will do.
    if (y.lengthSq() < 1e-8) y.set(0, 0, 1).cross(x)
    if (y.lengthSq() < 1e-8) y.set(0, 1, 0)
    y.normalize()
    const step = (value: number, size: number) => Math.round(value / size) * size
    mesh.geometry = sleeveGeometry(step(upper.length(), 0.01), step(lower.length(), 0.01), step(THREE.MathUtils.radToDeg(upper.angleTo(lower)), 4))
    mesh.position.copy(a)
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)))
  }
}

/** Builds one grappler and returns the function that moves it to a pose. */
export function mannequin(scene: THREE.Scene, look: Look) {
  const cloth = weave()
  const paint = (color: number, roughness: number, bumpMap: THREE.Texture | null = null) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, bumpMap, bumpScale: 1.3, envMapIntensity: 0.6, side: THREE.DoubleSide })
  const materials = {
    gi: paint(look.gi, 0.97, cloth),
    trim: paint(look.trim, 0.8, stitches('u')),
    collar: paint(look.trim, 0.8, stitches('v')),
    bar: paint(0x141416, 0.7, cloth),
    stripe: paint(0xf2f2ee, 0.7),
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
      // The top of the sleeve is part of the jacket.
      sleeve(scene, arm, materials.gi),
      sweep(scene, arm, [LIMBS.sleeve, LIMBS.cuff], [1.69, 1.81], materials.trim, 0),
      sweep(scene, arm, [LIMBS.sleeve, LIMBS.wrist], [1.76, 2], materials.skin, 0),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.trouser], [0, 1.8], materials.gi, 1),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.hem], [1.68, 1.81], materials.trim, 0),
      // The doubled cloth over the knee.
      sweep(scene, leg, [LIMBS.kneeTop, LIMBS.knee], [0.8, 1.32], materials.gi, 1),
      sweep(scene, leg, [LIMBS.thigh, LIMBS.ankle], [1.78, 2], materials.skin, 0),
    ]
  })
  // Rounds off where each limb leaves the trunk.
  const roots = (['l', 'r'] as const).flatMap((s) => [
    { joint: `${s}Hip` as const, part: ball(materials.gi, [0.107, 0.107, 0.107]) },
  ])

  // Torso in its own frame: x to the grappler's left, y up the spine, z forward.
  const torso = new THREE.Group()
  scene.add(torso)
  // The jacket is skinned to the trunk and both upper arms, all still at rest when it is bound.
  const armBones = SHOULDERS.map(({ at }) => {
    const bone = new THREE.Bone()
    bone.position.copy(at)
    scene.add(bone)
    return bone
  })
  const jacket = new THREE.SkinnedMesh(jacketGeometry(), [materials.gi, materials.skin])
  jacket.castShadow = jacket.receiveShadow = true
  jacket.frustumCulled = false
  scene.add(jacket)
  scene.updateMatrixWorld(true)
  jacket.bind(new THREE.Skeleton([torso as unknown as THREE.Bone, ...armBones]))
  // The thick collar around the neck, one front closing over the other.
  mesh(collarGeometry(0.05), materials.collar, torso)
  mesh(skirtGeometry(), materials.gi, torso)
  mesh(skirtGeometry(true), materials.trim, torso)

  mesh(beltGeometry(0.072, 0.136), materials.belt, torso)
  const knot = onJacket(0, 0.103)
  mesh(new RoundedBoxGeometry(0.072, 0.056, 0.036, 2, 0.015), materials.belt, torso).position.set(0, 0.103, knot.z + 0.012)
  for (const side of [-1, 1]) {
    const tail = mesh(new RoundedBoxGeometry(0.042, 0.175, 0.013, 2, 0.005), materials.belt, torso)
    tail.position.set(side * 0.04, 0.02, knot.z + 0.032)
    tail.rotation.set(-0.12, 0, side * 0.3)
    if (side === 1) {
      // The rank bar near the end of one tail, with its stripes.
      mesh(new RoundedBoxGeometry(0.045, 0.058, 0.017, 2, 0.004), materials.bar, tail).position.y = -0.045
      for (const y of [-0.058, -0.045]) mesh(new THREE.BoxGeometry(0.046, 0.006, 0.0185), materials.stripe, tail).position.y = y
    }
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

  // Hand frame: y along the fingers, z out of the back of the hand, origin at the wrist.
  const hand = (side: number) => {
    const group = new THREE.Group()
    scene.add(group)
    mesh(palmGeometry(side), materials.skin, group)
    // Four fingers and a thumb, each a skinned surface over a chain of joints that can curl.
    const digit = (parent: THREE.Object3D, lengths: number[], radius: number) => {
      let below = parent
      const joints = lengths.map((_, i) => {
        const joint = new THREE.Bone()
        joint.position.y = i ? lengths[i - 1] : 0
        below.add(joint)
        below = joint
        return joint
      })
      // The surface is shared between hands, so each keeps its own skin weights on a copy.
      const starts = lengths.slice(0, -1).reduce<number[]>((all, size) => [...all, (all[all.length - 1] ?? 0) + size], [])
      const skin = skinned(digitGeometry(lengths, radius).clone(), materials.skin, joints, starts, parent)
      group.updateMatrixWorld(true)
      skin.bind()
      return joints
    }
    const fingers = FINGERS.map(({ x, size }) => {
      const root = new THREE.Group()
      root.position.set(x, KNUCKLES, 0)
      group.add(root)
      return digit(root, [size, size * 0.75, size * 0.6], 0.0094)
    })
    const root = new THREE.Group()
    group.add(root)
    const thumb = digit(root, [0.035, 0.028], 0.0125)
    return { group, fingers, root, thumb }
  }

  // Foot frame: y towards the toes, z out of the top of the foot, origin at the ankle.
  const foot = (side: number) => {
    const group = new THREE.Group()
    scene.add(group)
    mesh(footGeometry(side), materials.skin, group)
    return group
  }

  const extremities = (['l', 'r'] as const).map((s) => ({ s, hand: hand(s === 'r' ? -1 : 1), foot: foot(s === 'l' ? -1 : 1) }))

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

    armBones.forEach((bone, i) => {
      const s = i ? 'r' : 'l'
      const rest = SHOULDERS[i].rest.clone().applyQuaternion(torso.quaternion)
      const now = at(`${s}Elbow`).sub(at(`${s}Shoulder`)).normalize()
      bone.position.copy(at(`${s}Shoulder`))
      bone.quaternion.setFromUnitVectors(rest, now).multiply(torso.quaternion)
    })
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
