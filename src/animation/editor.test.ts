import { describe, expect, it } from 'vitest'
import { drag, issues, loadFrames, adjust, rotate, formatFrames, validFrames, saveFrames, turn } from './editor'
import { frameOf, stepOf, tweenFrame, length, sample, solve, sub, type Frame, type Vec } from './rig'
import { upa as recorded } from './upa'

// Times below count captioned steps.
const upa = recorded.filter((f) => !f.tween)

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
  it('flags a foot pushed through the mat', () => {
    const broken: Frame[] = upa.map((f) => ({ ...f, you: { ...f.you, lFoot: [0.4, -0.2, -0.2] } }))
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

describe('shoulders and wrists', () => {
  it('moves the shoulder towards where it was dragged', () => {
    const { you, opponent } = start
    const target: Vec = [you.lShoulder[0], you.lShoulder[1] + 0.15, you.lShoulder[2]]
    const moved = solve({ ...drag(upa[0].you, 'lShoulder', target, you, opponent), lHand: [0, 0, 0], rHand: [0, 0, 0] })
    expect(length(sub(moved.lShoulder, target))).toBeLessThan(length(sub(you.lShoulder, target)))
  })

  it('stops the wrist at its range and interpolates it between steps', () => {
    const bent = adjust(upa[0].you, 'l', 'flex', 500)
    expect(bent.lFlex).toBe(70)
    expect(adjust(bent, 'rFoot', 'flex', 500).rFootFlex).toBe(50)
    const flat = { ...upa[1], you: { ...upa[1].you, lFlex: 0 } }
    expect(sample([{ ...upa[0], you: bent }, flat], 0.5).angles.you.l.flex).toBe(35)
  })
})

describe('rotation rings', () => {
  const quarter = Math.SQRT1_2
  it('turns the whole trunk in the world', () => {
    const pose = rotate({ ...upa[0].you, spine: [1, 0, 0], front: [0, 1, 0] }, 'chest', [0, 0, quarter, quarter])
    expect(length(sub(pose.spine, [0, 1, 0]))).toBeLessThan(0.01)
    expect(length(sub(pose.front, [-1, 0, 0]))).toBeLessThan(0.01)
  })

  it('reads wrist twist and bend, mirrored between hands', () => {
    const half = Math.PI / 12
    const twist: [number, number, number, number] = [0, Math.sin(half), 0, Math.cos(half)]
    expect(rotate({ ...upa[1].you, lTwist: 0 }, 'lWrist', twist).lTwist).toBe(-30)
    expect(rotate({ ...upa[1].you, rTwist: 0 }, 'rWrist', twist).rTwist).toBe(30)
    expect(rotate({ ...upa[1].you, lFlex: 0 }, 'lWrist', [Math.sin(half), 0, 0, Math.cos(half)]).lFlex).toBe(-30)
  })
})

describe('in-between frames', () => {
  const withTween = [upa[0], tweenFrame(upa, 0), ...upa.slice(1)]
  it('starts from where the movement already was, and keeps the captions aligned', () => {
    expect(length(sub(sample(withTween, 1).you.pelvis, sample(upa, 0.5).you.pelvis))).toBeLessThan(0.01)
    expect(stepOf(withTween, 1)).toBe(1)
    expect(frameOf(withTween, 1)).toBe(2)
  })

  it('survives saving and loading', () => {
    expect(validFrames(JSON.parse(formatFrames(withTween)), upa.length)).toBe(true)
    expect(JSON.parse(formatFrames(withTween))[1].tween).toBe(true)
  })
})
