import { describe, expect, it } from 'vitest'
import { deletesForever } from './moves'

describe('deletesForever', () => {
  it('is true only in the Bin', () => {
    expect(deletesForever('trash')).toBe(true)
    for (const use of ['inbox', 'archive', 'all', 'junk', 'snoozed', null, undefined] as const) {
      expect(deletesForever(use)).toBe(false)
    }
  })
})
