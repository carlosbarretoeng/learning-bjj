import * as THREE from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { HANDLES, type Handle, type Who } from './editor'
import type { Joints, Vec } from './rig'

/** Dots on the joints that can be dragged across the plane facing the camera. */
export function jointHandles(
  scene: THREE.Scene,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  orbit: OrbitControls,
  on: { start: (who: Who) => void; move: (who: Who, handle: Handle, point: Vec) => void },
) {
  const geometry = new THREE.SphereGeometry(0.028, 16, 12)
  const colors: Record<Who, number> = { you: 0x7df9ff, opponent: 0xffb020 }
  const dots = (['you', 'opponent'] as const).flatMap((who) =>
    HANDLES.map((handle) => {
      // Drawn over the bodies, so hidden joints can still be grabbed.
      const dot = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: colors[who], depthTest: false, transparent: true, opacity: 0.85 }))
      dot.renderOrder = 10
      dot.visible = false
      scene.add(dot)
      return { who, handle, dot }
    }),
  )

  // Three arrows on the last grabbed dot, to move it along one axis at a time (red X, green up, blue Z).
  const axes = new TransformControls(camera, canvas)
  axes.setSize(0.8)
  const helper = axes.getHelper()
  scene.add(helper)
  let chosen: (typeof dots)[number] | null = null
  axes.addEventListener('dragging-changed', (event) => {
    orbit.enabled = !event.value
    if (event.value && chosen) on.start(chosen.who)
  })
  axes.addEventListener('objectChange', () => {
    if (chosen) on.move(chosen.who, chosen.handle, chosen.dot.position.toArray())
  })

  const ray = new THREE.Raycaster()
  const plane = new THREE.Plane()
  let active: (typeof dots)[number] | null = null
  const offset = new THREE.Vector3()

  const aimAt = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1), camera)
  }
  const down = (event: PointerEvent) => {
    // The pointer is on an arrow: the gizmo handles it.
    if (axes.axis) return
    aimAt(event)
    const hit = ray.intersectObjects(dots.filter((d) => d.dot.visible).map((d) => d.dot))[0]
    if (!hit) return
    active = dots.find((d) => d.dot === hit.object)!
    chosen = active
    axes.attach(active.dot)
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), active.dot.position)
    const point = ray.ray.intersectPlane(plane, new THREE.Vector3())
    offset.copy(active.dot.position).sub(point ?? active.dot.position)
    orbit.enabled = false
    canvas.setPointerCapture(event.pointerId)
    on.start(active.who)
  }
  const move = (event: PointerEvent) => {
    if (!active) return
    aimAt(event)
    const point = ray.ray.intersectPlane(plane, new THREE.Vector3())
    if (point) on.move(active.who, active.handle, point.add(offset).toArray())
  }
  const up = () => {
    active = null
    orbit.enabled = true
  }
  // Capture phase, so the camera does not start orbiting when a dot is grabbed.
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  return {
    update(solved: Record<Who, Joints>, visible: boolean) {
      for (const { who, handle, dot } of dots) {
        dot.visible = visible
        dot.position.set(...solved[who][handle])
      }
      if (!visible && chosen) {
        axes.detach()
        chosen = null
      }
    },
    dispose() {
      axes.dispose()
      scene.remove(helper)
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
    },
  }
}
