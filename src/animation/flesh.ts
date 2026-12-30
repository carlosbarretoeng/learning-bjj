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
