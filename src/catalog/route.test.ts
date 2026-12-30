import { describe, expect, it } from 'vitest'
import { parseRoute, techniqueHref } from './route'

describe('parseRoute', () => {
  it('opens a technique page and falls back to the list', () => {
    expect(parseRoute(techniqueHref('upa'))).toBe('upa')
    expect(parseRoute('#/golpes/nope')).toBeNull()
    expect(parseRoute('')).toBeNull()
  })
})
