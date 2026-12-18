import { timingSafeEqual } from 'crypto'

/** What the loopback listener makes of one request: ours (with the code or the error), or something to ignore. */
export type RedirectResult =
  | { kind: 'ignore' }
  | { kind: 'answer'; code: string | null; error: string | null }

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Reads a request to the sign-in listener. Any local program (or a web page that guesses the port) can send this
 * port a request line `new URL` rejects, such as `//[`; that must not throw out of the listener and into the main
 * process. Only a GET carrying the right `state` counts.
 */
export function readRedirect(method: string | undefined, target: string | undefined, origin: string, state: string): RedirectResult {
  if (method !== 'GET') return { kind: 'ignore' }
  let q: URLSearchParams
  try {
    q = new URL(target ?? '/', origin).searchParams
  } catch {
    return { kind: 'ignore' }
  }
  const got = q.get('state')
  if (got === null || !same(got, state)) return { kind: 'ignore' }
  return { kind: 'answer', code: q.get('code'), error: q.get('error') }
}
