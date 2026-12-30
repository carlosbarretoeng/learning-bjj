import * as THREE from 'three'
import { expect, it } from 'vitest'
import { mannequin } from './mannequin'
import { sample } from './rig'
import { upa } from './upa'

it('never snaps a hand from one orientation to another between frames', () => {
  const scene = new THREE.Scene()
  const look = { gi: 1, trim: 2, belt: 3, skin: 4, hair: 5 }
  const movers = { you: mannequin(scene, look), opponent: mannequin(scene, look) }
  const last: Record<string, THREE.Quaternion> = {}
  let worst = { degrees: 0, where: '' }
  for (let n = 0; n <= (upa.length - 1) * 40; n++) {
    const time = n / 40
    const s = sample(upa, time)
    for (const who of ['you', 'opponent'] as const) {
      const hands = movers[who](s[who], s[who === 'you' ? 'opponent' : 'you'], s.grips[who], s.angles[who])
      for (const side of ['l', 'r'] as const) {
        const degrees = THREE.MathUtils.radToDeg(last[who + side]?.angleTo(hands[side]) ?? 0)
        if (degrees > worst.degrees) worst = { degrees, where: `${who} ${side} at ${time}` }
        last[who + side] = hands[side].clone()
      }
    }
  }
  expect(worst.degrees, worst.where).toBeLessThan(45)
})
