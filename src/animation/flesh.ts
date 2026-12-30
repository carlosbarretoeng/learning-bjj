import * as THREE from 'three'

/** Hands and feet, modelled as smooth surfaces around a few simple volumes. */

type Field = (p: THREE.Vector3) => number

/** Distance to a rounded cone from `a` (radius `ra`) to `b` (radius `rb`), optionally flattened along z. */
function bone(a: [number, number, number], b: [number, number, number], ra: number, rb: number, flat = 1): Field {
  const from = new THREE.Vector3(...a)
  const along = new THREE.Vector3(...b).sub(from)
  const q = new THREE.Vector3()
  return (p) => {
    q.copy(p).sub(from)
    const t = THREE.MathUtils.clamp(q.dot(along) / along.lengthSq(), 0, 1)
    q.addScaledVector(along, -t)
    q.z /= flat
    return (q.length() - THREE.MathUtils.lerp(ra, rb, t)) * Math.min(flat, 1)
  }
}

/** Joins volumes, filling the crease between them over a distance `k`. */
const blend = (k: number, fields: Field[]): Field => (p) =>
  fields.reduce((d, field) => {
    const other = field(p)
    const h = Math.max(k - Math.abs(d - other), 0) / k
    return Math.min(d, other) - (h * h * k) / 4
  }, 1)

const nearest = (fields: Field[]): Field => (p) => fields.reduce((d, field) => Math.min(d, field(p)), 1)

/** Surface of a field inside a box (surface nets): one vertex per crossed cell, one quad per crossed edge. */
function surface(field: Field, min: [number, number, number], max: [number, number, number], cell: number) {
  const size = min.map((low, i) => Math.ceil((max[i] - low) / cell) + 1)
  const [nx, ny, nz] = size
  const at = (x: number, y: number, z: number) => (z * ny + y) * nx + x
  const values = new Float32Array(nx * ny * nz)
  const p = new THREE.Vector3()
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    values[at(x, y, z)] = field(p.set(min[0] + x * cell, min[1] + y * cell, min[2] + z * cell))
  }

  const positions: number[] = []
  const normals: number[] = []
  const vertex = new Int32Array(nx * ny * nz).fill(-1)
  const gradient = (v: THREE.Vector3) => {
    const step = cell / 2
    const d = (dx: number, dy: number, dz: number) => field(p.set(v.x + dx, v.y + dy, v.z + dz))
    return new THREE.Vector3(d(step, 0, 0) - d(-step, 0, 0), d(0, step, 0) - d(0, -step, 0), d(0, 0, step) - d(0, 0, -step)).normalize()
  }
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const first = at(x, y, z)
    const row = nx * ny
    const inside = +(values[first] < 0) + +(values[first + 1] < 0) + +(values[first + nx] < 0) + +(values[first + nx + 1] < 0)
      + +(values[first + row] < 0) + +(values[first + row + 1] < 0) + +(values[first + row + nx] < 0) + +(values[first + row + nx + 1] < 0)
    if (inside === 0 || inside === 8) continue
    const sum = new THREE.Vector3()
    let crossings = 0
    for (let corner = 0; corner < 8; corner++) {
      for (const axis of [1, 2, 4]) {
        if (corner & axis) continue
        const a = [x + (corner & 1), y + ((corner >> 1) & 1), z + (corner >> 2)]
        const b = [x + ((corner | axis) & 1), y + (((corner | axis) >> 1) & 1), z + ((corner | axis) >> 2)]
        const va = values[at(a[0], a[1], a[2])]
        const vb = values[at(b[0], b[1], b[2])]
        if (va < 0 === vb < 0) continue
        const t = va / (va - vb)
        sum.x += a[0] + (b[0] - a[0]) * t
        sum.y += a[1] + (b[1] - a[1]) * t
        sum.z += a[2] + (b[2] - a[2]) * t
        crossings++
      }
    }
    if (!crossings) continue
    const v = sum.multiplyScalar(cell / crossings).add(new THREE.Vector3(...min))
    vertex[at(x, y, z)] = positions.length / 3
    positions.push(v.x, v.y, v.z)
    const n = gradient(v)
    normals.push(n.x, n.y, n.z)
  }

  const index: number[] = []
  const point = (i: number) => new THREE.Vector3().fromArray(positions, i * 3)
  const triangle = (a: number, b: number, c: number) => {
    const face = point(b).sub(point(a)).cross(point(c).sub(point(a)))
    const outward = new THREE.Vector3().fromArray(normals, a * 3)
    if (face.dot(outward) >= 0) index.push(a, b, c)
    else index.push(a, c, b)
  }
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const first = at(x, y, z)
    const sign = values[first] < 0
    if ((x + 1 >= nx || values[first + 1] < 0 === sign) && (y + 1 >= ny || values[first + nx] < 0 === sign) && (z + 1 >= nz || values[first + nx * ny] < 0 === sign)) continue
    const here = [x, y, z]
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3
      const v = (axis + 2) % 3
      const next = [...here]
      next[axis]++
      if (next[axis] >= size[axis] || !here[u] || !here[v]) continue
      if (values[at(x, y, z)] < 0 === values[at(next[0], next[1], next[2])] < 0) continue
      const around = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([du, dv]) => {
        const c = [...here]
        c[u] -= du
        c[v] -= dv
        return vertex[at(c[0], c[1], c[2])]
      })
      if (around.some((i) => i < 0)) continue
      triangle(around[0], around[1], around[2])
      triangle(around[0], around[2], around[3])
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(index)
  return geometry
}

const cache = new Map<string, THREE.BufferGeometry>()
const once = (key: string, make: () => THREE.BufferGeometry) => cache.get(key) ?? cache.set(key, make()).get(key)!

/** Where the four fingers leave the palm, and how long their first bone is. */
export const FINGERS = [0.03, 0.035, 0.033, 0.026].map((size, i) => ({ x: -0.029 + i * 0.0195, size }))
export const KNUCKLES = 0.086

/** Frame: y along the fingers, z out of the back of the hand, origin at the wrist. */
export const palmGeometry = (side: number) =>
  once(`palm${side}`, () =>
    surface(
      blend(0.014, [
        bone([0, -0.012, 0], [0, 0.022, 0], 0.025, 0.026, 0.68),
        // Metacarpals fanning out from the wrist to each knuckle.
        ...FINGERS.map(({ x }) => bone([x * 0.45, 0.018, 0], [x, KNUCKLES, 0], 0.0145, 0.0105, 0.95)),
        // The pad at the root of the thumb.
        bone([side * 0.014, 0.012, -0.004], [side * 0.033, 0.042, -0.006], 0.018, 0.012),
      ]),
      [-0.06, -0.045, -0.035],
      [0.06, 0.11, 0.035],
      0.0033,
    ),
  )

/** One digit, straight, starting at its first joint. `lengths` are its bones. */
export const digitGeometry = (lengths: number[], radius: number) =>
  once(`digit${lengths.join()}${radius}`, () => {
    let y = 0
    const parts = lengths.map((size, i) => {
      const from = radius * (1 - i * 0.1)
      const part = bone([0, y, 0], [0, y + size, 0], from, from * 0.88, 0.92)
      y += size
      return part
    })
    return surface(blend(0.002, parts), [-0.022, -0.02, -0.022], [0.022, y + 0.02, 0.022], 0.0026)
  })

/** Frame: y towards the toes, z out of the top of the foot, origin at the ankle. `side` mirrors it. */
export const footGeometry = (side: number) =>
  once(`foot${side}`, () => {
    // Big toe on the inner side, then smaller and shorter towards the outside.
    const toes = Array.from({ length: 5 }, (_, i) => {
      const x = side * (-0.033 + i * 0.0178)
      const radius = i === 0 ? 0.0135 : 0.0092 - i * 0.0005
      const end = 0.184 - i * 0.0085
      return bone([x, 0.14, -0.041], [x * 1.04, end, -0.043], radius, radius * 0.92)
    })
    const body = blend(0.02, [
      bone([0, 0, 0.004], [0, -0.004, -0.018], 0.029, 0.033),
      bone([0, -0.02, -0.03], [0, -0.006, -0.03], 0.029, 0.029),
      bone([0, 0, -0.018], [side * -0.012, 0.125, -0.04], 0.033, 0.019),
      bone([side * 0.002, 0, -0.026], [side * 0.026, 0.118, -0.041], 0.027, 0.016),
      bone([side * -0.028, 0.128, -0.04], [side * 0.033, 0.12, -0.042], 0.017, 0.014, 0.85),
    ])
    return surface(blend(0.006, [body, nearest(toes)]), [-0.07, -0.065, -0.07], [0.07, 0.2, 0.045], 0.0032)
  })

/**
 * Attaches a surface to a chain of joints so it bends with them. `starts` gives, for each joint
 * after the first, the height (in the surface's own frame) at which it takes over.
 */
export function skinned(geometry: THREE.BufferGeometry, material: THREE.Material, joints: THREE.Object3D[], starts: number[], parent: THREE.Object3D) {
  const count = geometry.getAttribute('position').count
  const index = new Uint16Array(count * 4)
  const weight = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const y = geometry.getAttribute('position').getY(i)
    let joint = 0
    while (joint < starts.length && y > starts[joint] + 0.006) joint++
    index[i * 4] = joint
    weight[i * 4] = 1
    if (joint < starts.length && y > starts[joint] - 0.006) {
      const next = (y - starts[joint] + 0.006) / 0.012
      index[i * 4 + 1] = joint + 1
      weight[i * 4] = 1 - next
      weight[i * 4 + 1] = next
    }
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4))
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  parent.add(mesh)
  return { mesh, bind: () => mesh.bind(new THREE.Skeleton(joints as THREE.Bone[])) }
}

/** Half widths of the jacketed trunk at each height, from its hem to the base of the neck. */
const TRUNK: [number, number][] = [
  [-0.035, 0.14], [0.03, 0.163], [0.09, 0.15], [0.16, 0.157], [0.27, 0.16],
  [0.39, 0.168], [0.48, 0.148], [0.54, 0.085], [0.565, 0.03],
]
const WIDE = 1.18
const DEEP = 0.76

/** The trunk as a stack of ellipses, rounded off at both ends. */
const trunk: Field = (p) => {
  const y = THREE.MathUtils.clamp(p.y, TRUNK[0][0], TRUNK[TRUNK.length - 1][0])
  const i = Math.max(TRUNK.findIndex(([h]) => h >= y), 1)
  const [y0, r0] = TRUNK[i - 1]
  const [y1, r1] = TRUNK[i]
  // A smooth curve through the profile: straight segments would show as bands of shade.
  const slope = (k: number) => {
    const before = TRUNK[Math.max(k - 1, 0)]
    const after = TRUNK[Math.min(k + 1, TRUNK.length - 1)]
    return (after[1] - before[1]) / (after[0] - before[0])
  }
  const span = y1 - y0
  const t = (y - y0) / span
  const radius = (2 * t ** 3 - 3 * t ** 2 + 1) * r0 + (t ** 3 - 2 * t ** 2 + t) * span * slope(i - 1) + (-2 * t ** 3 + 3 * t ** 2) * r1 + (t ** 3 - t ** 2) * span * slope(i)
  const across = (Math.hypot(p.x / WIDE, p.z / DEEP) - radius) * DEEP
  return Math.max(across, TRUNK[0][0] - p.y, p.y - TRUNK[TRUNK.length - 1][0])
}

const seat: Field = blend(0.035, [
  bone([-0.062, -0.012, -0.012], [0.062, -0.012, -0.012], 0.094, 0.094, 0.95),
  bone([-0.11, 0.002, 0], [0.11, 0.002, 0], 0.082, 0.082, 0.95),
])

/** Frame: x to the grappler's left, y up the spine, z forward, origin at the pelvis. */
const body = blend(0.035, [
  trunk,
  seat,
  // Across the shoulders, then up the slope to the neck.
  bone([0, 0.47, 0], [-0.172, 0.452, 0], 0.07, 0.05, 0.95),
  bone([0, 0.47, 0], [0.172, 0.452, 0], 0.07, 0.05, 0.95),
  bone([-0.145, 0.488, -0.01], [-0.035, 0.54, -0.012], 0.046, 0.044),
  bone([0.145, 0.488, -0.01], [0.035, 0.54, -0.012], 0.046, 0.044),
])

/** Cloth creasing where the jacket is gathered under the belt. */
const jacket: Field = (p) => body(p) + 0.0036 * Math.sin(p.y * 120 + Math.sin(p.x * 34) * 2.2) * Math.exp(-(((p.y - 0.19) / 0.08) ** 2))

/** Where the shoulders are on the trunk, and the direction the sleeves are cut in. */
export const SHOULDERS = [1, -1].map((side) => ({
  at: new THREE.Vector3(side * 0.19, 0.5, 0),
  // Forward, out and down: close to where the arms spend most of the movement.
  rest: new THREE.Vector3(side * 0.38, -0.7, 0.6).normalize(),
}))

const sleeves: Field[] = SHOULDERS.map(({ at, rest }) => {
  const start: [number, number, number] = [at.x * 0.82, at.y - 0.035, 0]
  const end = at.clone().addScaledVector(rest, 0.25).toArray()
  return bone(start, end, 0.07, 0.056)
})

/**
 * Jacket, seat and the top of both sleeves in one surface. Each point follows the trunk, an upper
 * arm, or a bit of both, so the shoulder bends without a seam. Bones: trunk, left arm, right arm.
 */
/** The front of the collar on the wearer's left, from the neck down to the other hip. */
const LAPEL: [number, number][] = [[0.062, 0.52], [0.055, 0.48], [0.038, 0.43], [0.004, 0.37], [-0.05, 0.28], [-0.115, 0.13]]

/** Whether a point of the jacket is bare skin: the V between the lapels, or inside the collar. */
function bare(p: THREE.Vector3) {
  const behind = p.y > 0.535 && (p.x / 0.05) ** 2 + ((p.z + 0.008) / 0.05) ** 2 < 1
  if (behind) return true
  if (p.z < 0 || p.y < LAPEL[3][1]) return false
  const i = [2, 1, 0].find((i) => p.y <= LAPEL[i][1])
  const half = i === undefined ? LAPEL[0][0] : THREE.MathUtils.mapLinear(p.y, LAPEL[i + 1][1], LAPEL[i][1], LAPEL[i + 1][0], LAPEL[i][0])
  // Narrower at the very top, where the shoulder slopes away from the collar.
  return Math.abs(p.x) < (p.y > 0.52 ? 0.045 : half)
}

/** Group 0 is cloth, group 1 the skin showing at the neck. */
export const jacketGeometry = () =>
  once('jacket', () => {
    const geometry = surface(blend(0.05, [jacket, ...sleeves]), [-0.38, -0.16, -0.18], [0.38, 0.62, 0.25], 0.0076)
    const position = geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    const index = new Uint16Array(position.count * 4)
    const weight = new Float32Array(position.count * 4)
    const p = new THREE.Vector3()
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i)
      // A slanted projection for the weave: it has no seam to show.
      uv[i * 2] = (p.x + p.z * 0.8) / 0.3
      uv[i * 2 + 1] = (p.y + p.z * 0.5) / 0.25
      const arm = p.x > 0 ? 0 : 1
      const { at, rest } = SHOULDERS[arm]
      const along = p.clone().sub(at).dot(rest)
      const follows = THREE.MathUtils.smoothstep(jacket(p) - sleeves[arm](p), -0.045, 0.035) * THREE.MathUtils.smoothstep(along, -0.05, 0.07)
      index.set([0, arm + 1, 0, 0], i * 4)
      weight.set([1 - follows, follows, 0, 0], i * 4)
    }
    const faces = geometry.getIndex()!
    const cloth: number[] = []
    const open: number[] = []
    const centre = new THREE.Vector3()
    for (let i = 0; i < faces.count; i += 3) {
      const corners = [faces.getX(i), faces.getX(i + 1), faces.getX(i + 2)]
      centre.set(0, 0, 0)
      for (const corner of corners) centre.addScaledVector(p.fromBufferAttribute(position, corner), 1 / 3)
      ;(bare(centre) ? open : cloth).push(...corners)
    }
    geometry.setIndex([...cloth, ...open])
    geometry.addGroup(0, cloth.length, 0)
    geometry.addGroup(cloth.length, open.length, 1)
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4))
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4))
    return geometry
  })

/** How far from `from`, going towards `towards`, the jacket ends: found walking in from outside. */
function skin(from: THREE.Vector3, towards: THREE.Vector3) {
  const p = new THREE.Vector3()
  let outside = 0.34
  while (outside > 0 && jacket(p.copy(from).addScaledVector(towards, outside)) > 0) outside -= 0.006
  let inside = outside
  outside += 0.006
  for (let i = 0; i < 12; i++) {
    const middle = (inside + outside) / 2
    if (jacket(p.copy(from).addScaledVector(towards, middle)) > 0) outside = middle
    else inside = middle
  }
  return outside
}

/** A point just off the chest (`face` 1) or back (-1) at height `y`, `x` to the side. */
export function onJacket(x: number, y: number, face = 1) {
  const from = new THREE.Vector3(x, y, 0)
  const towards = new THREE.Vector3(0, 0, face)
  return from.addScaledVector(towards, skin(from, towards) + 0.006)
}

/** A flat band lying on the jacket all the way round, between two heights. */
export const beltGeometry = (low: number, high: number) =>
  once(`belt${low}`, () => {
    const around = 64
    const positions: number[] = []
    const index: number[] = []
    for (let i = 0; i <= around; i++) {
      const angle = (i / around) * Math.PI * 2
      const towards = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
      // Lip, face, face, lip: the edges tuck back into the cloth.
      for (const [y, off] of [[low, -0.001], [low + 0.004, 0.009], [high - 0.004, 0.009], [high, -0.001]]) {
        const radius = skin(new THREE.Vector3(0, y, 0), towards) + off
        positions.push(towards.x * radius, y, towards.z * radius)
      }
      if (i < around) for (let j = 0; j < 3; j++) {
        const a = i * 4 + j
        index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.filter((_, i) => i % 3 !== 2), 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return geometry
  })

/** Which way the jacket's surface faces at a point near it. */
function facing(p: THREE.Vector3) {
  const d = (dx: number, dy: number, dz: number) => jacket(new THREE.Vector3(p.x + dx, p.y + dy, p.z + dz))
  return new THREE.Vector3(d(0.004, 0, 0) - d(-0.004, 0, 0), d(0, 0.004, 0) - d(0, -0.004, 0), d(0, 0, 0.004) - d(0, 0, -0.004)).normalize()
}

/**
 * The collar as one band: up from the right hip over the chest, around behind the neck and down the
 * other side, where it goes under the first. Only one front shows below the crossing.
 */
export const collarGeometry = (width: number) =>
  once('collar', () => {
    const side = (mirror: number, lift: number) =>
      LAPEL.map(([x, y]) => {
        const at = onJacket(mirror * x, y)
        const normal = facing(at)
        return { at: at.addScaledVector(normal, lift - 0.006), normal }
      })
    const neck = [0.8, 0.45, 0, -0.45, -0.8].map((turn) => {
      const angle = Math.PI + turn * Math.PI * 0.72
      const out = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle))
      return { at: new THREE.Vector3(out.x * 0.064, 0.556 + 0.012 * (1 - Math.abs(turn)), out.z * 0.058 - 0.008), normal: out.clone().add(new THREE.Vector3(0, 0.7, 0)).normalize() }
    })
    const path = [...side(1, 0.009).reverse(), ...neck, ...side(-1, 0.002).slice(0, 4)]
    const line = new THREE.CatmullRomCurve3(path.map((point) => point.at))
    const normals = new THREE.CatmullRomCurve3(path.map((point) => point.normal))
    const rows = Array.from({ length: 121 }, (_, i) => {
      const t = i / 120
      const at = line.getPoint(t)
      const normal = normals.getPoint(t).normalize()
      const across = normal.clone().cross(line.getTangent(t)).normalize()
      // Edge, face, face, edge: it sinks into the cloth at both sides.
      return [[-1, -0.007], [-0.72, 0.008], [0.72, 0.008], [1, -0.007]].map(([offset, out]) =>
        at.clone().addScaledVector(across, (offset * width) / 2).addScaledVector(normal, out),
      )
    })
    return sheet(rows)
  })

/** A sheet lying on the jacket: `rows` of points, each the same length, joined into strips. */
function sheet(rows: THREE.Vector3[][]) {
  const across = rows[0].length
  const positions = rows.flatMap((row) => row.flatMap((p) => [p.x, p.y, p.z]))
  const uv = rows.flatMap((row, i) => row.flatMap((_, j) => [j / (across - 1), i / 6]))
  const index: number[] = []
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < across - 1; j++) {
      const a = i * across + j
      index.push(a, a + across, a + 1, a + 1, a + across, a + across + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** The jacket below the belt: loose, a little flared, and parted at the front. */
export const skirtGeometry = (hem = false) =>
  once(`skirt${hem}`, () => {
    const around = 56
    const opening = 0.16
    const heights = hem ? [-0.006, -0.024] : [0.095, 0.05, 0.012, -0.022]
    // The hem is a stitched strip just outside the cloth it finishes.
    const flare = hem ? [0.0195, 0.022] : [0.002, 0.009, 0.015, 0.019]
    const rows = Array.from({ length: around + 1 }, (_, i) => {
      // One front corner laps over the other.
      const angle = opening - 0.3 + (i / around) * (Math.PI * 2 - opening + 0.3 - opening + 0.3)
      const towards = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
      const lap = i > around - 6 ? 0.006 : 0
      return heights.map((y, k) => {
        const radius = skin(new THREE.Vector3(0, y, 0), towards) + flare[k] + lap
        return new THREE.Vector3(towards.x * radius, y, towards.z * radius)
      })
    })
    return sheet(rows)
  })

/**
 * One whole sleeve for an arm bent by `degrees`: shoulder at the origin, upper arm along +x, the
 * forearm turning towards +y. Being a single surface it has no rim or joint to show, and as its
 * shape depends only on the bend, each one is made once and then just placed.
 */
export const sleeveGeometry = (upper: number, forearm: number, degrees: number) =>
  once(`sleeve${upper},${forearm},${degrees}`, () => {
    const angle = THREE.MathUtils.degToRad(degrees)
    const along = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0)
    const elbow = new THREE.Vector3(upper, 0, 0)
    const wrist = elbow.clone().addScaledVector(along, forearm * 0.77)
    // It starts thin, well inside the jacket, and stops square under the cuff.
    const arm = blend(0.03, [
      bone([upper * 0.28, 0, 0], elbow.toArray(), 0.042, 0.064),
      bone(elbow.toArray(), wrist.clone().addScaledVector(along, 0.05).toArray(), 0.064, 0.055),
    ])
    const field: Field = (p) => Math.max(arm(p), p.clone().sub(wrist).dot(along))
    const reach = 0.08
    const min: [number, number, number] = [Math.min(upper * 0.28, wrist.x) - reach, -reach, -reach]
    const max: [number, number, number] = [Math.max(upper, wrist.x) + reach, Math.max(0, wrist.y) + reach, reach]
    const geometry = surface(field, min, max, 0.0095)
    const position = geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = (position.getX(i) + position.getZ(i) * 0.8) / 0.3
      uv[i * 2 + 1] = (position.getY(i) + position.getZ(i) * 0.5) / 0.25
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    return geometry
  })
