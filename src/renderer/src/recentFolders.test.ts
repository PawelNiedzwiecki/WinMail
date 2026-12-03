import { describe, expect, it } from 'vitest'
import { addRecent, parseRecent } from './recentFolders'

describe('addRecent', () => {
  it('puts the newest first without repeating it', () => {
    expect(addRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
  })

  it('forgets the oldest', () => {
    expect(addRecent(['a', 'b', 'c', 'd', 'e', 'f'], 'g')).toEqual(['g', 'a', 'b', 'c', 'd', 'e'])
  })
})

describe('parseRecent', () => {
  it('keeps only lists of paths', () => {
    expect(parseRecent({ one: ['a', 2, 'b'], two: 'x' })).toEqual({ one: ['a', 'b'] })
    expect(parseRecent(['a'])).toBeNull()
    expect(parseRecent(null)).toBeNull()
  })
})
