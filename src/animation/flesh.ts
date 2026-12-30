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
  [-0.035, 0.132], [0.03, 0.153], [0.09, 0.14], [0.16, 0.142], [0.27, 0.148],
  [0.39, 0.162], [0.48, 0.148], [0.54, 0.085], [0.565, 0.03],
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

export const jacketGeometry = () =>
  once('jacket', () => {
    const geometry = surface(jacket, [-0.27, -0.15, -0.17], [0.27, 0.6, 0.17], 0.0072)
    // A slanted projection for the weave: it has no seam to show.
    const position = geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = (position.getX(i) + position.getZ(i) * 0.8) / 0.3
      uv[i * 2 + 1] = (position.getY(i) + position.getZ(i) * 0.5) / 0.25
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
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

/** A flat collar on the chest, following `path` (x, y) from the neck down, `width` across. */
export const lapelGeometry = (path: [number, number][], width: number, lift: number) =>
  once(`lapel${path.join()}${lift}`, () => {
    const curve = new THREE.SplineCurve(path.map(([x, y]) => new THREE.Vector2(x, y)))
    const steps = 40
    const positions: number[] = []
    const uv: number[] = []
    const index: number[] = []
    for (let i = 0; i <= steps; i++) {
      const point = curve.getPoint(i / steps)
      const tangent = curve.getTangent(i / steps)
      const across = new THREE.Vector2(-tangent.y, tangent.x).multiplyScalar(width / 2)
      // Edge, face, face, edge: it sinks into the cloth at both sides.
      for (const [offset, out] of [[-1, -0.008], [-0.75, lift], [0.75, lift], [1, -0.008]]) {
        const at = onJacket(point.x + across.x * offset, point.y + across.y * offset)
        positions.push(at.x, at.y, at.z + out)
        uv.push((offset * width) / 0.1, i / 8)
      }
      if (i < steps) for (let j = 0; j < 3; j++) {
        const a = i * 4 + j
        index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return geometry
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

/** The open V below the neck, between the lapels: from `top` down to where they cross. */
export const neckline = (top: number, bottom: number, width: number) =>
  once(`neckline${top}${bottom}`, () =>
    sheet(
      Array.from({ length: 13 }, (_, i) => {
        const y = THREE.MathUtils.lerp(top, bottom, i / 12)
        const half = (width / 2) * (1 - i / 12) + 0.002
        return Array.from({ length: 7 }, (_, j) => onJacket(((j / 3 - 1) * half), y).add(new THREE.Vector3(0, 0, -0.003)))
      }),
    ),
  )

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
