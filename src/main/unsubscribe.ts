import { net } from 'electron'
import type { AuditResult, ListMessage, MailingList, MoveTarget, SendInput, UnsubscribeResult } from '../shared/types'
import { AUDIT_DAYS, listKey, parseMailto, rankLists } from '../shared/unsubscribe'
import type { Store } from './store'

/**
 * The unsubscribe link comes from the sender, so it is untrusted: it must not aim WinMail at the user's own machine or
 * network (localhost, private, link-local and cloud-metadata addresses, single-label hosts, or a URL with a login).
 * This checks what the link says; `oneClick` also checks the addresses its name resolves to.
 */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (!host) return false
  if (host.startsWith('[')) {
    // IPv6 literal: allow only global unicast (2000::/3), and not IPv4-mapped or documentation ranges.
    const h = host.slice(1, -1)
    return /^[23][0-9a-f]{0,3}:/.test(h) && !h.startsWith('2001:db8') && !h.includes('.')
  }
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (v4.slice(1).some((n) => Number(n) > 255)) return false
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    )
  }
  if (/^[\d.x]+$/i.test(host)) return false // 0x7f.1, 2130706433 and other odd numeric forms
  if (!host.includes('.')) return false
  return !/(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host)
}

/**
 * A public-looking name can still point at this machine or the local network, so every address it resolves to is
 * checked too. The request looks the name up again, so a server that changes its answer in between is not stopped.
 */
async function resolvesToPublic(url: string): Promise<boolean> {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  const { endpoints } = await net.resolveHost(host).catch(() => {
    throw new Error("The sender's server could not be found. Try the link in the message instead.")
  })
  return endpoints.every(({ address }) => isPublicHttpsUrl(`https://${address.includes(':') ? `[${address}]` : address}`))
}

/** RFC 8058 one-click unsubscribe: a POST to the https link the sender gave. */
export async function oneClick(url: string): Promise<void> {
  if (!isPublicHttpsUrl(url) || !(await resolvesToPublic(url))) throw new Error('Only secure unsubscribe links to public websites are supported.')
  const res = await net.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
    // No cookies, and no following a redirect to somewhere the check above never saw.
    credentials: 'omit',
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000)
  })
  if (res.status >= 300 && res.status < 400) {
    throw new Error("The sender's server sent us somewhere else. Try the link in the message instead.")
  }
  if (!res.ok) throw new Error(`The sender's server answered ${res.status}. Try the link in the message instead.`)
}

/** What the Unsubscribe audit needs from the mail service. */
export interface AuditMail {
  listMail(accountId: string, since: Date): Promise<ListMessage[]>
  send(input: SendInput): Promise<string>
  move(accountId: string, path: string, uids: number[], target: MoveTarget, uidValidity?: string): Promise<unknown>
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Unsubscribe audit. `scan` asks every enabled account's server for its list mail of the last 90 days and ranks the
 * lists; the result stays here, so `unsubscribe` acts on list keys and never on a URL or UID from the window.
 */
export class Unsubscriber {
  private last: { lists: Map<string, MailingList>; messages: Map<string, ListMessage[]> } | null = null

  constructor(
    private store: Store,
    private mail: AuditMail,
    private post: (url: string) => Promise<void> = oneClick
  ) {}

  async scan(now = new Date()): Promise<AuditResult> {
    const accounts = this.store.listAccounts().filter((a) => a.enabled)
    const since = new Date(now.getTime() - AUDIT_DAYS * 86_400_000)
    const settled = await Promise.allSettled(accounts.map((a) => this.mail.listMail(a.id, since)))
    const messages: ListMessage[] = []
    const errors: AuditResult['errors'] = []
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') messages.push(...s.value)
      else errors.push({ accountId: accounts[i]!.id, error: errMsg(s.reason) })
    })
    if (accounts.length && errors.length === accounts.length) throw new Error(errors[0]!.error)
    const own = this.store.listAccounts().map((a) => a.email)
    const lists = rankLists(messages, own, this.store.unsubscribed())
    const byKey = new Map<string, ListMessage[]>()
    for (const m of messages) byKey.set(listKey(m), [...(byKey.get(listKey(m)) ?? []), m])
    this.last = { lists: new Map(lists.map((l) => [l.key, l])), messages: byKey }
    return { lists, days: AUDIT_DAYS, errors }
  }

  /** Leaves each list in turn; one failing doesn't stop the rest. */
  async unsubscribe(keys: string[], opts: { moveToBin: boolean }, now = new Date()): Promise<UnsubscribeResult[]> {
    const out: UnsubscribeResult[] = []
    for (const key of [...new Set(keys)]) out.push(await this.one(key, opts.moveToBin, now))
    return out
  }

  private async one(key: string, moveToBin: boolean, now: Date): Promise<UnsubscribeResult> {
    const list = this.last?.lists.get(key)
    if (!list) return { key, ok: false, way: null, error: 'This list is no longer in the audit. Look through your mail again.' }
    const u = list.unsubscribe
    try {
      if (list.way === 'one-click' && u?.url) {
        await this.post(u.url)
      } else if (list.way === 'email' && u?.mailto) {
        const m = parseMailto(u.mailto)
        if (!m) throw new Error("The list's unsubscribe address can't be read.")
        await this.mail.send({ accountId: list.accountId, to: m.to, subject: m.subject, text: m.body })
      } else if (list.way === 'web') {
        return { key, ok: false, way: 'web', error: 'This list can only be left on its web page.' }
      } else {
        return { key, ok: false, way: null, error: 'This list offers no way to unsubscribe.' }
      }
    } catch (e) {
      return { key, ok: false, way: list.way, error: errMsg(e) }
    }
    this.store.addUnsubscribed(key, now.toISOString())
    const result: UnsubscribeResult = { key, ok: true, way: list.way }
    if (moveToBin) {
      try {
        result.moved = await this.toBin(this.last?.messages.get(key) ?? [])
      } catch (e) {
        result.error = `Unsubscribed, but its mail could not be moved to the Bin: ${errMsg(e)}`
      }
    }
    return result
  }

  /** Moves a list's scanned messages to the Bin, one folder at a time. */
  private async toBin(messages: ListMessage[]): Promise<number> {
    const groups = new Map<string, { accountId: string; mailbox: string; uidValidity?: string; uids: number[] }>()
    for (const m of messages) {
      const k = `${m.accountId}|${m.mailbox}|${m.uidValidity ?? ''}`
      const g = groups.get(k) ?? { accountId: m.accountId, mailbox: m.mailbox, uidValidity: m.uidValidity, uids: [] }
      g.uids.push(m.uid)
      groups.set(k, g)
    }
    let moved = 0
    for (const g of groups.values()) {
      for (let i = 0; i < g.uids.length; i += 300) {
        const part = g.uids.slice(i, i + 300)
        await this.mail.move(g.accountId, g.mailbox, part, 'trash', g.uidValidity)
        moved += part.length
      }
    }
    return moved
  }
}
