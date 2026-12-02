import { describe, expect, it } from 'vitest'
import { providerForEmail } from './providers'

describe('providerForEmail', () => {
  it.each([
    ['person@icloud.com', 'icloud'],
    ['person@me.com', 'icloud'],
    ['person@yahoo.com', 'yahoo'],
    ['person@hotmail.com', 'outlook'],
    ['person@gmail.com', 'gmail']
  ])('maps %s to %s', (email, provider) => {
    expect(providerForEmail(email)).toBe(provider)
  })

  it('leaves custom domains to manual setup', () => {
    expect(providerForEmail('person@example.org')).toBeNull()
  })
})
