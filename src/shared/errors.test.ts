import { describe, expect, it } from 'vitest'
import {
  BAD_PASSWORD_MESSAGE,
  OFFLINE_MESSAGE,
  REAUTH_MESSAGE,
  UNREACHABLE_MESSAGE,
  errorKind,
  friendlyError,
  looksOffline
} from './errors'

const err = (code: string, message = code) => Object.assign(new Error(message), { code })

describe('friendly server errors', () => {
  it('asks a Google account to sign in again and a password account for its password', () => {
    const auth = { authenticationFailed: true, message: 'Invalid credentials' }
    expect(friendlyError(auth, { oauth: true })).toBe(REAUTH_MESSAGE)
    expect(friendlyError(auth)).toBe(BAD_PASSWORD_MESSAGE)
    expect(friendlyError({ code: 'EAUTH' })).toBe(BAD_PASSWORD_MESSAGE)
  })

  it('does not blame the host name while offline', () => {
    expect(friendlyError(err('ENOTFOUND'), { online: false })).toBe(OFFLINE_MESSAGE)
    expect(friendlyError(err('ETIMEDOUT'), { online: false })).toBe(OFFLINE_MESSAGE)
    expect(friendlyError(err('ENOTFOUND'), { online: true })).toBe('Server not found. Check the host name.')
  })

  it('reads a dropped or unreachable network as a network problem, not a setting', () => {
    expect(friendlyError(err('EAI_AGAIN'))).toBe(UNREACHABLE_MESSAGE)
    expect(friendlyError(err('ECONNRESET'))).toBe(UNREACHABLE_MESSAGE)
    expect(friendlyError(err('ECONNREFUSED'), { online: false })).toBe('Connection refused. Check the port and security setting.')
  })

  it('falls back to the server text', () => {
    expect(friendlyError({ responseText: 'Mailbox is busy' })).toBe('Mailbox is busy')
    expect(friendlyError(new Error('boom'))).toBe('boom')
  })
})

describe('error kinds', () => {
  it('finds sign-in errors, also inside a longer message', () => {
    expect(errorKind(REAUTH_MESSAGE)).toBe('auth')
    expect(errorKind(`Work: ${BAD_PASSWORD_MESSAGE}`)).toBe('auth')
  })

  it('finds network errors', () => {
    expect(errorKind(OFFLINE_MESSAGE)).toBe('offline')
    expect(errorKind(UNREACHABLE_MESSAGE)).toBe('offline')
    expect(errorKind('Could not reach Google. Check your internet connection.')).toBe('offline')
    expect(errorKind('Connection timed out.')).toBe('offline')
  })

  it('leaves anything else as a plain error', () => {
    expect(errorKind('Server not found. Check the host name.')).toBe('other')
  })
})

describe('the Offline state', () => {
  it('is on whenever the PC has no network', () => {
    expect(looksOffline(false, ['a'], [])).toBe(true)
  })

  it('is on when every account failed to reach its server', () => {
    const problems = [
      { accountId: 'a', message: UNREACHABLE_MESSAGE },
      { accountId: 'b', message: 'Connection timed out.' }
    ]
    expect(looksOffline(true, ['a', 'b'], problems)).toBe(true)
  })

  it('is off when one account is down and another works, or the error is about settings', () => {
    expect(looksOffline(true, ['a', 'b'], [{ accountId: 'a', message: UNREACHABLE_MESSAGE }])).toBe(false)
    expect(looksOffline(true, ['a'], [{ accountId: 'a', message: BAD_PASSWORD_MESSAGE }])).toBe(false)
    expect(looksOffline(true, [], [])).toBe(false)
  })
})
