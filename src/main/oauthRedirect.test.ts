import { describe, expect, it } from 'vitest'
import { readRedirect } from './oauthRedirect'

const O = 'http://127.0.0.1:5555'

describe('readRedirect', () => {
  it('returns the code of a request with the right state', () => {
    expect(readRedirect('GET', '/?state=abc&code=xyz', O, 'abc')).toEqual({ kind: 'answer', code: 'xyz', error: null })
  })
  it('returns the error Google reports', () => {
    expect(readRedirect('GET', '/?state=abc&error=access_denied', O, 'abc')).toEqual({ kind: 'answer', code: null, error: 'access_denied' })
  })
  it('ignores a wrong or missing state', () => {
    expect(readRedirect('GET', '/?state=nope&code=x', O, 'abc').kind).toBe('ignore')
    expect(readRedirect('GET', '/?code=x', O, 'abc').kind).toBe('ignore')
    expect(readRedirect('GET', '/?state=ab&code=x', O, 'abc').kind).toBe('ignore')
  })
  it('ignores anything but GET', () => {
    expect(readRedirect('POST', '/?state=abc&code=x', O, 'abc').kind).toBe('ignore')
  })
  it('does not throw on a request target URL cannot parse', () => {
    for (const t of ['//[', 'http://[', 'http://a:b@[::1']) expect(readRedirect('GET', t, O, 'abc')).toEqual({ kind: 'ignore' })
  })
})
