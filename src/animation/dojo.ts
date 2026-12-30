import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Draws on a canvas and returns it as a colour texture. */
function painted(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Fine speckle, so flat colours read as vinyl or plaster. */
function speckle(g: CanvasRenderingContext2D, width: number, height: number, count: number) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.035)'
    // A fixed scatter: the same mat every time.
    g.fillRect((i * 7919) % width, (i * 104729 + i * i) % height, 1, 1)
  }
}

/** The academy: a tatami with its fighting area, padded walls and warm light. */
export function dojo(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  // Soft light arriving from every direction, so cloth and skin keep their shape in the shade.
  const studio = new THREE.PMREMGenerator(renderer)
  scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.32
  studio.dispose()

  // Ten metres of mat in one-metre tiles: blue in the middle, a yellow band, dark outside.
  const tile = 128
  const mats = painted(tile * 10, tile * 10, (g) => {
    for (let x = 0; x < 10; x++) {
      for (let y = 0; y < 10; y++) {
        const ring = Math.max(Math.abs(x - 4.5), Math.abs(y - 4.5))
        g.fillStyle = ring < 2 ? '#2e5b8c' : ring < 3 ? '#c29a35' : '#2a2f38'
        g.fillRect(x * tile, y * tile, tile, tile)
        g.strokeStyle = 'rgba(0,0,0,0.35)'
        g.lineWidth = 2
        g.strokeRect(x * tile + 1, y * tile + 1, tile - 2, tile - 2)
      }
    }
    speckle(g, tile * 10, tile * 10, 26000)
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ map: mats, roughness: 0.92 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = 0.015
  floor.receiveShadow = true

  const panels = painted(2048, 512, (g) => {
    g.fillStyle = '#6b6057'
    g.fillRect(0, 0, 2048, 512)
    g.fillStyle = '#1f3a5c'
    g.fillRect(0, 372, 2048, 140)
    g.fillStyle = '#8a6a45'
    g.fillRect(0, 360, 2048, 12)
    g.fillStyle = 'rgba(0,0,0,0.35)'
    for (let x = 0; x < 2048; x += 128) g.fillRect(x, 372, 4, 140)
    // High windows letting in the late afternoon.
    for (let x = 96; x < 2048; x += 512) {
      g.fillStyle = '#d9c7a4'
      g.fillRect(x, 205, 220, 115)
      g.fillStyle = '#6b6057'
      for (let i = 1; i < 4; i++) g.fillRect(x + i * 55 - 3, 205, 6, 115)
      g.fillRect(x, 260, 220, 6)
    }
    speckle(g, 2048, 512, 16000)
  })
  const walls = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 3.6, 48, 1, true), new THREE.MeshBasicMaterial({ map: panels, side: THREE.BackSide, color: 0xc4c4c4 }))
  walls.position.y = 1.8

  scene.background = new THREE.Color(0x17150f)
  scene.fog = new THREE.Fog(0x17150f, 6, 16)
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2)
  sun.position.set(1.2, 3, 1.6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.008
  sun.shadow.radius = 4
  Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5 })
  const rim = new THREE.DirectionalLight(0x9cc4ff, 1.1)
  rim.position.set(-2.5, 1.5, -2)
  scene.add(new THREE.HemisphereLight(0xeef2ff, 0x4a3b2c, 0.75), sun, rim, floor, walls)
}
