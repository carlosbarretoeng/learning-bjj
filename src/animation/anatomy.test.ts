import { describe, expect, it } from 'vitest'
import { armAngles, armInTorso, footAxes, legAngles, LEG_LIMITS, LIMITS } from './anatomy'
import { sample, sub } from './rig'
import { upa as recorded } from './upa'

// Times below count captioned steps.
const upa = recorded.filter((f) => !f.tween)

describe('feet', () => {
  it('point away from the hips while you bridge on your back', () => {
    for (const time of [0, 1, 2, 2.5, 3]) {
      const { you } = sample(upa, time)
      for (const side of ['l', 'r'] as const) {
        const { toes, top } = footAxes(you, side)
        const fromHips = sub(you[`${side}Ankle`], you.pelvis)
        expect(toes[0] * fromHips[0] + toes[2] * fromHips[2]).toBeGreaterThan(0)
        expect(top[1]).toBeGreaterThan(0.8)
      }
    }
  })
})

describe('joints', () => {
  // Steps 4 to 6 (bridge and roll) still break some limits and need to be posed again.
  it.todo('stay within limits during the bridge and the roll')

  it('stay within limits, with arms outside your torso, in steps 1 to 3', () => {
    for (let step = 0; step <= 2 * 20; step++) {
      const { you } = sample(upa, step / 20)
      for (const side of ['l', 'r'] as const) expect(armInTorso(you, side, you)).toBeLessThan(0.1)
      for (const joints of [sample(upa, step / 20).you]) {
        for (const side of ['l', 'r'] as const) {
          const arm = armAngles(joints, side)
          const leg = legAngles(joints, side)
          expect(arm.rotation).toBeLessThanOrEqual(LIMITS.rotation)
          expect(arm.flexion).toBeLessThanOrEqual(LIMITS.flexion)
          expect(arm.behind).toBeLessThanOrEqual(LIMITS.behind)
          expect(arm.across).toBeLessThanOrEqual(LIMITS.across)
          expect(leg.hip).toBeGreaterThanOrEqual(LEG_LIMITS.hip)
          expect(leg.knee).toBeLessThanOrEqual(LEG_LIMITS.knee)
          expect(leg.behind).toBeLessThanOrEqual(LEG_LIMITS.behind)
          expect(leg.across).toBeLessThanOrEqual(LEG_LIMITS.across)
        }
      }
    }
  })
})
