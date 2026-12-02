/**
 * Error text shown for mail servers, and what the window can offer about it. Errors cross from the main process as
 * plain text, so the kind of an error is read back from these exact wordings.
 */

/** An expired or revoked Google sign-in; the error offers "Sign in again". */
export const REAUTH_MESSAGE = 'Google sign-in expired or was revoked. Sign in again to keep getting mail.'

/** A password account the server refused; the error offers "Sign in again" (the account's server settings). */
export const BAD_PASSWORD_MESSAGE = 'Username or password is incorrect. Most providers need an app-specific password.'

/** Any failure to reach a server while this PC has no network. Never blames the account's settings. */
export const OFFLINE_MESSAGE = "You're offline. WinMail will reconnect when the network is back."

/** A server that could not be reached while the PC seems to be online: the network, not the settings, is the likely cause. */
export const UNREACHABLE_MESSAGE = "Can't reach the server. Check your internet connection."

/** Google's token server could not be reached (see google.ts). */
const GOOGLE_UNREACHABLE = 'Could not reach Google. Check your internet connection.'

/** Socket errors that mean the network is down or changed under the connection, not that a setting is wrong. */
const NETWORK_CODES = new Set([
  'EAI_AGAIN',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'ECONNRESET',
  'EPIPE',
  'ECONNABORTED',
  'ENOTCONNECTED',
  'NoConnection'
])

interface ServerError {
  authenticationFailed?: boolean
  responseText?: string
  code?: string
  responseCode?: number
  message?: string
}

export function isAuthError(err: unknown): boolean {
  const e = (err ?? {}) as ServerError
  return !!e.authenticationFailed || e.code === 'EAUTH' || e.responseCode === 535
}

/**
 * Plain words for an IMAP or SMTP failure. `oauth` is a Google sign-in account (an auth failure means signing in
 * again); `online` is whether this PC has a network, so a lookup failure offline doesn't blame the host name.
 */
export function friendlyError(err: unknown, opts: { oauth?: boolean; online?: boolean } = {}): string {
  const e = (err ?? {}) as ServerError
  if (isAuthError(err)) return opts.oauth ? REAUTH_MESSAGE : BAD_PASSWORD_MESSAGE
  const network = !!e.code && (NETWORK_CODES.has(e.code) || e.code === 'ENOTFOUND' || e.code === 'ETIMEDOUT' || e.code === 'ETIMEOUT')
  if (opts.online === false && network) return OFFLINE_MESSAGE
  if (e.code === 'ENOTFOUND') return 'Server not found. Check the host name.'
  if (e.code === 'ECONNREFUSED') return 'Connection refused. Check the port and security setting.'
  if (e.code === 'ETIMEDOUT' || e.code === 'ETIMEOUT') return 'Connection timed out.'
  if (e.code && NETWORK_CODES.has(e.code)) return UNREACHABLE_MESSAGE
  if (e.code === 'ESOCKET' || /certificate|SSL|TLS/i.test(e.message ?? '')) {
    return `Secure connection failed: ${e.message}`
  }
  return e.responseText || e.message || String(err)
}

/** What an error offers: signing in again, nothing but waiting for the network, or a retry. */
export type ErrorKind = 'auth' | 'offline' | 'other'

export function errorKind(message: string): ErrorKind {
  if (message.includes(REAUTH_MESSAGE) || message.includes(BAD_PASSWORD_MESSAGE)) return 'auth'
  if (
    message.includes(OFFLINE_MESSAGE) ||
    message.includes(UNREACHABLE_MESSAGE) ||
    message.includes(GOOGLE_UNREACHABLE) ||
    message.includes('Connection timed out.')
  ) {
    return 'offline'
  }
  return 'other'
}

/** One error per account, as the sidebar and the message list show them; `accountId` is null for a list-wide one. */
export interface AccountProblem {
  accountId: string | null
  message: string
}

/**
 * Whether the errors are really one "Offline" state: the PC says it has no network, or every account failed to reach
 * its server (one account down while others work is that account's problem, not being offline). Then one calm banner
 * replaces them.
 */
export function looksOffline(online: boolean, accountIds: string[], problems: AccountProblem[]): boolean {
  if (!online) return true
  if (!accountIds.length) return false
  return accountIds.every((id) => problems.some((p) => p.accountId === id && errorKind(p.message) === 'offline'))
}
