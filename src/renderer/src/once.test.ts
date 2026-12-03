import { describe, expect, it, vi } from 'vitest'
import { once } from './once'

describe('once', () => {
  it('runs the action for the first call only', () => {
    const run = vi.fn(async () => {})
    const wrapped = once(run)
    wrapped()
    wrapped()
    expect(run).toHaveBeenCalledTimes(1)
  })
})
