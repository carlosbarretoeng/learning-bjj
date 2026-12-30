import { describe, expect, it } from 'vitest'
import { drag, issues, loadFrames, saveFrames, turn } from './editor'
import { length, sample, solve, sub, type Frame } from './rig'
import { upa } from './upa'

const start = sample(upa, 0)

describe('drag', () => {
  it('grabs the other body when a hand is dropped on it, and lets go away from it', () => {
    const near = drag(upa[0].you, 'lWrist', start.opponent.rWrist, start.you, start.opponent)
    expect(near.lHand).toBe('rWrist')
    expect(drag(near, 'lWrist', [1, 1, 1], start.you, start.opponent).lHand).toEqual([1, 1, 1])
  })

  it('bends the elbow towards where it was dragged', () => {
    const { opponent } = start
    const target = opponent.lElbow.map((x, i) => x + (i === 2 ? 0.3 : 0)) as typeof opponent.lElbow
    const pose = drag(upa[0].opponent, 'lElbow', target, opponent, start.you)
    const moved = solve(pose as Parameters<typeof solve>[0])
    expect(moved.lElbow[2]).toBeGreaterThan(opponent.lElbow[2])
  })
})

describe('turn', () => {
  it('rotates the front around the spine and back', () => {
    const pose = turn(turn(upa[0].you, 90), -90)
    expect(length(sub(pose.front, upa[0].you.front))).toBeLessThan(0.01)
  })
})

describe('issues', () => {
  it('flags a leg folded the wrong way', () => {
    const broken: Frame[] = upa.map((f) => ({ ...f, you: { ...f.you, lKnee: [0, -1, 0], pelvis: [0, 0.05, 0] } }))
    expect(issues(broken, 0).some((i) => i.who === 'you' && i.problem === 'belowMat')).toBe(true)
  })
})

describe('saved poses', () => {
  it('round-trips and ignores broken data', () => {
    let saved = ''
    saveFrames(upa, { setItem: (_, v) => void (saved = v), removeItem: () => {} })
    expect(loadFrames(upa, { getItem: () => saved })).toEqual(upa)
    expect(loadFrames(upa, { getItem: () => '[{"you":{}}]' })).toBe(upa)
    expect(loadFrames(upa, { getItem: () => '{oops' })).toBe(upa)
  })
})
