import { describe, expect, it } from 'vitest'
import { LENGTHS, length, sample, sub } from './rig'
import { upa as recorded } from './upa'

// Times below count captioned steps.
const upa = recorded.filter((f) => !f.tween)

const BONES = [
  ['pelvis', 'chest', LENGTHS.spine],
  ['lShoulder', 'lElbow', LENGTHS.upperArm], ['rElbow', 'rWrist', LENGTHS.forearm],
  ['lHip', 'lKnee', LENGTHS.thigh], ['rKnee', 'rAnkle', LENGTHS.shin],
] as const

const times = Array.from({ length: (upa.length - 1) * 20 + 1 }, (_, i) => i / 20)

describe('upa animation', () => {
  it('keeps limb lengths and stays above the floor', () => {
    for (const time of times) {
      for (const joints of [sample(upa, time).you, sample(upa, time).opponent]) {
        for (const [from, to, size] of BONES) expect(length(sub(joints[to], joints[from]))).toBeCloseTo(size, 5)
        for (const point of Object.values(joints)) expect(point[1]).toBeGreaterThan(0)
      }
    }
  })

  it('grips the arm from outside, without going through it', () => {
    const { you, opponent } = sample(upa, 2)
    for (const gap of [length(sub(you.lWrist, opponent.rWrist)), length(sub(you.rWrist, opponent.rElbow))]) {
      expect(gap).toBeGreaterThan(0.06)
      expect(gap).toBeLessThan(0.11)
    }
  })
})
