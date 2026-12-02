import { describe, expect, it } from 'vitest'
import { MARK_READ_DELAY_MS, markReadDelay } from './reading'

describe('markReadDelay', () => {
  it('marks read at once when shown', () => {
    expect(markReadDelay('shown')).toBe(0)
  })
  it('waits a few seconds', () => {
    expect(markReadDelay('delay')).toBe(MARK_READ_DELAY_MS)
    expect(MARK_READ_DELAY_MS).toBeGreaterThanOrEqual(2000)
  })
  it('never marks read when only by hand', () => {
    expect(markReadDelay('manual')).toBeNull()
  })
  it('treats a missing setting as when shown', () => {
    expect(markReadDelay(undefined)).toBe(0)
  })
})
