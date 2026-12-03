// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismiss, setToastsPaused, toast, updateToast } from './toasts'

/** Whether the toast is still showing; leaves it as it is apart from restarting its timer. */
const shows = (id: number) => updateToast(id, { text: 'probe', duration: 0 })

describe('toasts', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    setToastsPaused(false)
    vi.useRealTimers()
  })

  it('does not bring a dismissed toast back', () => {
    const id = toast({ text: 'Sending in 5 s…', duration: 0 })
    dismiss(id)
    expect(updateToast(id, { text: 'Sending in 4 s…' })).toBe(false)
    expect(updateToast(id, { text: 'Sending in 3 s…' })).toBe(false)
  })

  it('keeps the time left while paused', () => {
    const id = toast({ text: 'Moved', duration: 1000 })
    vi.advanceTimersByTime(600)
    setToastsPaused(true)
    vi.advanceTimersByTime(5000)
    setToastsPaused(false)
    vi.advanceTimersByTime(399)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(shows(id)).toBe(false)
  })
})
