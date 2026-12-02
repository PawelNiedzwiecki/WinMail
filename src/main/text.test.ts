import { describe, expect, it } from 'vitest'
import { makePreview } from './text'

describe('makePreview', () => {
  it('drops divider lines so the preview shows words', () => {
    const text = 'Cloudflare\n==================================\nUpcoming Domain Auto Renewals\n---------------------\n'
    expect(makePreview(text)).toBe('Cloudflare Upcoming Domain Auto Renewals')
  })
  it('keeps ordinary punctuation and short runs', () => {
    expect(makePreview('Wait... what? A-B == C')).toBe('Wait... what? A-B == C')
  })
  it('skips quoted lines and collapses whitespace', () => {
    expect(makePreview('> old\nHi   there\n\nbye')).toBe('Hi there bye')
  })
})
