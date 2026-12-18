import {
  ImapFlow,
  type ListResponse,
  type MessageAddressObject,
  type MessageEnvelopeObject,
  type MessageStructureObject,
  type SearchObject
} from 'imapflow'
import { net } from 'electron'
import nodemailer from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import type Mail from 'nodemailer/lib/mailer'
import { simpleParser, type AddressObject, type HeaderLines } from 'mailparser'
import { randomUUID } from 'crypto'
import { mkdir, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import type {
  Account,
  AccountInput,
  AddGoogleResult,
  AccountLabels,
  Address,
  AttachmentInfo,
  CalendarInvite,
  InviteAnswer,
  LabelChange,
  LabelColour,
  LabelInfo,
  LabelSupport,
  ListMessage,
  MailChangedEvent,
  MailQuery,
  MailProgressEvent,
  MailboxInfo,
  MessageDetail,
  MessageSummary,
  MoveResult,
  MoveTarget,
  OutgoingAttachment,
  SendInput,
  SnoozedInfo,
  SpecialUse,
  TestResult,
  Unsubscribe
} from '../shared/types'
import { getProvider } from '../shared/providers'
import { categorize } from '../shared/categorize'
import { isAutomatic } from '../shared/waiting'
import { isHeld, type Holdable, type HoldRule } from '../shared/delivery'
import { OWN_ID_PREFIX } from '../shared/brief'
import { NEWSLETTER_FOLDER, looksLikeNewsletter } from '../shared/newsletters'
import { listIdOf, parseUnsubscribe as parseListUnsubscribe } from '../shared/unsubscribe'
import type { FlagRow, FolderState, FolderStatus, MailCache, SnapState } from './cache'
import type { AccountLabelStore, Snoozed, Store } from './store'
import {
  GMAIL_SYSTEM_FOLDER,
  KEYWORD_DEFAULTS,
  defaultColour,
  gmailLabels,
  isLabelKeyword,
  keywordFor,
  keywordLabels,
  keywordName
} from './labels'
import { decodeCharset, decodeTransfer, htmlToText, makePreview } from './text'
import { headerValue, isReplyHeaders, messageIds, parentIds } from './headers'
import { imapNeedsCheck, keepImap, toGmailQuery, toImapSearch } from './query'
import { GoogleTokens, signIn as googleSignIn, type GoogleSignIn } from './google'
import { errorKind, friendlyError as describeError, isAuthError } from '../shared/errors'
import { TEMP_ROOT } from './attachments'
import { buildReply, findCalendarPart, isInlineCalendar, parseInvite } from './calendar'

/** Either a password or an OAuth access token (XOAUTH2). */
export type Creds = Pick<Account, 'imap' | 'smtp' | 'username'> & { password?: string; accessToken?: string }

/** IDLE is restarted this often; see `imapClient`. */
const MAX_IDLE_MS = 10 * 60_000

/** Waits before reopening a connection the server or the network dropped, growing with each failed try. */
const RECONNECT_MS = [5_000, 15_000, 60_000, 5 * 60_000]

function imapClient(c: Creds): ImapFlow {
  return new ImapFlow({
    host: c.imap.host,
    port: c.imap.port,
    secure: c.imap.security === 'tls',
    doSTARTTLS: c.imap.security === 'starttls' ? true : c.imap.security === 'none' ? false : undefined,
    auth: c.accessToken ? { user: c.username, accessToken: c.accessToken } : { user: c.username, pass: c.password },
    logger: false,
    // `os: false`: mail servers are not told which Windows build this is.
    clientInfo: { name: 'WinMail', version: '0.1.0', os: false },
    // Restarting IDLE now and then writes to the socket, so a connection that died quietly (the app can run for days
    // in the tray) is noticed and reopened instead of waiting silently.
    maxIdleTime: MAX_IDLE_MS
  })
}

function smtpTransport(c: Creds) {
  return nodemailer.createTransport({
    host: c.smtp.host,
    port: c.smtp.port,
    secure: c.smtp.security === 'tls',
    requireTLS: c.smtp.security === 'starttls',
    ignoreTLS: c.smtp.security === 'none',
    auth: c.accessToken
      ? { type: 'OAuth2', user: c.username, accessToken: c.accessToken }
      : { user: c.username, pass: c.password }
  })
}

/** Server error in plain words; a lookup failure while this PC has no network says so instead of blaming the host. */
function friendlyError(err: unknown, oauth = false): string {
  return describeError(err, { oauth, online: net.isOnline() })
}

const SPECIAL: Record<string, SpecialUse> = {
  '\\Inbox': 'inbox',
  '\\Drafts': 'drafts',
  '\\Sent': 'sent',
  '\\Junk': 'junk',
  '\\Trash': 'trash',
  '\\Archive': 'archive',
  '\\All': 'all',
  '\\Flagged': 'flagged'
}

const SPECIAL_NAME: Record<SpecialUse, string> = {
  inbox: 'Inbox',
  drafts: 'Drafts',
  sent: 'Sent',
  junk: 'Junk',
  trash: 'Bin',
  archive: 'Archive',
  all: 'All Mail',
  flagged: 'Flagged',
  snoozed: 'Snoozed',
  newsletters: 'Newsletters'
}

const SPECIAL_ORDER: SpecialUse[] = [
  'inbox',
  'snoozed',
  'drafts',
  'sent',
  'junk',
  'trash',
  'archive',
  'all',
  'flagged',
  'newsletters'
]

/** A LIST-STATUS answer this young still describes the folder, so a folder it says is unchanged is not opened. */
const STATUS_FRESH_MS = 10_000

/** More new messages than this in one folder start its saved list again instead of being fetched one by one. */
const MAX_NEW_MESSAGES = 200
/**
 * Unread Inbox messages looked at to find held mail: the newest ones, which is where held mail is. Past this many
 * unread messages since the day before the last Delivery, the older ones count as shown (failing open: they show in
 * the count, and Mark All as Read marks them), which is logged.
 */
const MAX_HELD_SCAN = 500
/** How long a held count is reused while the Inbox looks unchanged; covers servers without CONDSTORE. */
const HELD_MEMO_MS = 2 * 60_000

const CATEGORY_QUERY = /^category:\w+$/

const REFUSED_FLAGS = 'The server refused to change the flags.'

const REFUSED_LABELS = 'The server refused to change the labels.'

const NO_KEYWORDS = "This account's server can't store labels on messages."

/** Whether the selected folder takes new keywords: PERMANENTFLAGS has `\*`, or the server did not say. */
function keywordsAllowed(mb: ImapFlow['mailbox']): boolean {
  if (!mb) return false
  return !mb.permanentFlags || mb.permanentFlags.has('\\*')
}

/** Header on WinMail's own drafts that keeps the Waiting for switch (days, or 0 for off); never on sent mail. */
const WAIT_HEADER = 'X-WinMail-Wait'

/** Most messages fetched when looking for replies to one waited-for message. */
const MAX_REPLY_ROWS = 50
/** Message-IDs per OR search when looking for replies, to stay inside servers' limits on search size. */
const REPLY_SEARCH_BATCH = 20

/**
 * Fetched mail that answers something: what the Waiting for list needs to tell whether a person replied. Only
 * messages with In-Reply-To or References are passed on.
 */
export interface ReplyCandidate {
  accountId: string
  /** Message-IDs in In-Reply-To and References. */
  parents: string[]
  from: string
  /** ISO date. */
  date: string
  /** Out-of-office answers and bounces, which are not replies from a person. */
  automatic: boolean
}

/** Folder WinMail creates for snoozed mail. */
export const SNOOZE_FOLDER = 'WinMail Snoozed'

interface TextPart {
  part: string
  type: string
  encoding?: string
  charset?: string
}

function walk(node: MessageStructureObject, fn: (n: MessageStructureObject) => void): void {
  fn(node)
  node.childNodes?.forEach((c) => walk(c, fn))
}

function findTextPart(root: MessageStructureObject | undefined): TextPart | null {
  if (!root) return null
  let plain: TextPart | null = null
  let html: TextPart | null = null
  walk(root, (n) => {
    if (n.disposition === 'attachment' || n.childNodes) return
    const part = n.part ?? '1'
    const t = n.type.toLowerCase()
    const info = { part, type: t, encoding: n.encoding, charset: n.parameters?.charset }
    if (t === 'text/plain' && !plain) plain = info
    if (t === 'text/html' && !html) html = info
  })
  return plain ?? html
}

function hasAttachments(root: MessageStructureObject | undefined): boolean {
  let found = false
  if (root) walk(root, (n) => (found ||= n.disposition === 'attachment'))
  return found
}

/** A calendar invitation in the message: a text/calendar part, or an attached .ics file. */
function hasInvite(root: MessageStructureObject | undefined): boolean {
  let found = false
  if (root) {
    walk(root, (n) => {
      const name = n.dispositionParameters?.filename ?? n.parameters?.name ?? ''
      found ||= /^(text\/calendar|application\/ics)$/i.test(n.type) || /\.ics$/i.test(name)
    })
  }
  return found
}

/** What the Brief reads from a delivered message besides its summary. */
interface BriefFacts {
  hasInvite: boolean
  bulk: boolean
  automatic: boolean
}

function toAddresses(list: { name?: string; address?: string }[] | undefined): Address[] {
  return (list ?? []).map((a) => ({ name: a.name || a.address || '', email: a.address ?? '' }))
}

function parsedAddresses(a: AddressObject | AddressObject[] | undefined): Address[] {
  const arr = Array.isArray(a) ? a : a ? [a] : []
  return arr.flatMap((x) =>
    x.value.map((v) => ({ name: v.name || v.address || '', email: v.address ?? '' }))
  )
}

/** Headers fetched with every message summary. */
const SUMMARY_HEADERS = ['references', 'list-id', 'list-unsubscribe', 'list-post', 'precedence', 'auto-submitted', 'x-autoreply', 'x-autorespond']

/** Whether raw summary headers look like a Newsletter (shared/newsletters.ts). */
function newsletterFrom(hdr: string, from: string, subject: string, isReply: boolean): boolean {
  return looksLikeNewsletter({
    from,
    subject,
    listUnsubscribe: headerValue(hdr, 'list-unsubscribe'),
    listPost: headerValue(hdr, 'list-post'),
    isReply,
    automated: /^auto-submitted:\s*(?!no\b)\S/im.test(hdr)
  })
}

/** An Inbox message as Newsletter magazine sees it: enough to decide, without downloading a preview. */
export interface NewsletterCandidate {
  uid: number
  from: Address
  newsletter: boolean
  messageId?: string
  /** ISO time the server received it (INTERNALDATE, which survives moves). */
  arrivedAt?: string
}

function formatAddresses(list: Address[]): string {
  return list.map((a) => (a.name && a.name !== a.email ? `"${a.name.replace(/["\\]/g, '\\$&')}" <${a.email}>` : a.email)).join(', ')
}

/** List-Unsubscribe (RFC 2369) with List-Unsubscribe-Post (RFC 8058). */
function parseUnsubscribe(lines: HeaderLines): Unsubscribe | null {
  const value = (key: string) =>
    lines
      .find((l) => l.key === key)
      ?.line.replace(/^[^:]*:\s*/, '')
      .replace(/\r?\n\s+/g, ' ')
  return parseListUnsubscribe(value('list-unsubscribe'), value('list-unsubscribe-post'))
}

/** Headers the Unsubscribe audit reads. */
const LIST_HEADERS = ['list-unsubscribe', 'list-unsubscribe-post', 'list-id']
/** The audit looks at this many of the newest messages per folder, at most. */
const AUDIT_MAX_PER_FOLDER = 5000

/** Builds a message; `keepBcc` for copies that stay with you (Sent, Drafts), never for sending. */
async function compile(mail: Mail.Options, keepBcc: boolean): Promise<Buffer> {
  const node = new MailComposer(mail).compile()
  node.keepBcc = keepBcc
  return node.build()
}

const IMAGE_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }

/**
 * Pasted images arrive as `data:` URLs, which many mail apps don't show. Turns them into
 * inline parts referenced by `cid:`, as nodemailer's transport would (MailComposer doesn't).
 */
function inlineImages(html: string): { html: string; parts: Mail.Attachment[] } {
  const parts: Mail.Attachment[] = []
  const out = html.replace(
    /(<img\b[^>]*?\ssrc\s*=\s*)(["'])data:(image\/\w+);base64,([^"']*)\2/gi,
    (_m, pre: string, q: string, type: string, data: string) => {
      const cid = `${randomUUID()}@winmail`
      const ext = IMAGE_EXT[type.toLowerCase()] ?? type.split('/')[1]!.replace(/\W.*$/, '')
      parts.push({
        cid,
        filename: `image-${parts.length + 1}.${ext}`,
        contentType: type,
        content: Buffer.from(data, 'base64'),
        contentDisposition: 'inline'
      })
      return `${pre}${q}cid:${cid}${q}`
    }
  )
  return { html: out, parts }
}

/** UIDs as the shortest list of `a:b` ranges, for commands that name many messages. */
function packUids(uids: number[]): string {
  const sorted = [...new Set(uids)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++
    out.push(j > i ? `${sorted[i]}:${sorted[j]}` : String(sorted[i]))
    i = j + 1
  }
  return out.join(',')
}

/** The UIDs in a list made by `packUids` or joined with commas; null for anything else (e.g. `5:*`) or a huge range. */
function unpackUids(list: string): Set<number> | null {
  if (!/^[\d,:]+$/.test(list)) return null
  const out = new Set<number>()
  for (const part of list.split(',')) {
    const [from, to = from] = part.split(':').map(Number)
    if (from === undefined || to === undefined || to < from || to - from > 100_000) return null
    for (let u = from; u <= to; u++) out.add(u)
  }
  return out
}

/** Folder state worth keeping from a LIST-STATUS answer; null when the server did not give all of it. */
function folderStatus(s: { messages?: number; uidNext?: number; uidValidity?: bigint; highestModseq?: bigint } | false | undefined): FolderStatus | null {
  if (!s || typeof s.messages !== 'number' || typeof s.uidNext !== 'number' || typeof s.uidValidity !== 'bigint') return null
  return {
    uidValidity: String(s.uidValidity),
    uidNext: s.uidNext,
    messages: s.messages,
    highestModseq: typeof s.highestModseq === 'bigint' ? String(s.highestModseq) : undefined
  }
}

/**
 * A fetch also returns rows the server volunteered (a flag change on some other message, sometimes without a UID),
 * and may split one message over several rows. Merges those and keeps only messages that were asked for, with
 * their envelope, so nothing half-empty is ever saved. `uids` is the UID list that was requested, if it was one.
 */
function onlyAsked<T extends { uid?: number; envelope?: unknown }>(rows: T[], uids: string | null): T[] {
  const asked = uids ? unpackUids(uids) : null
  const byUid = new Map<number, T>()
  for (const r of rows) {
    if (r.uid === undefined || (asked && !asked.has(r.uid))) continue
    const have = byUid.get(r.uid)
    byUid.set(r.uid, have ? Object.assign(have, r) : r)
  }
  return [...byUid.values()].filter((r) => r.envelope)
}

/** Previews kept in memory; oldest are dropped first. */
const MAX_PREVIEWS = 5000

/** How long to stay in another folder before re-selecting the inbox so IDLE watches it. */
const INBOX_RETURN_MS = 3000

/** The second connection used for uploads closes after this long without work. */
const UPLOAD_IDLE_MS = 60_000

/** A second IMAP connection for draft saves and Sent copies; see `withUpload`. */
interface Upload {
  client: Promise<ImapFlow>
  /** Operations running on it now; the idle timer starts when this drops to zero. */
  active: number
  idle?: NodeJS.Timeout
}

/** Subject prefix and wording of an RSVP, as Outlook and Google Calendar write them. */
const REPLY_WORDS: Record<InviteAnswer, { subject: string; verb: string }> = {
  ACCEPTED: { subject: 'Accepted', verb: 'accepted' },
  TENTATIVE: { subject: 'Tentative', verb: 'tentatively accepted' },
  DECLINED: { subject: 'Declined', verb: 'declined' }
}

const isCalendarAttachment = (a: AttachmentInfo) =>
  /^(text\/calendar|application\/ics)$/i.test(a.contentType) || /\.ics$/i.test(a.filename)

export class MailService {
  private clients = new Map<string, ImapFlow>()
  private pending = new Map<string, Promise<ImapFlow>>()
  private previews = new Map<string, string>()
  private specialPaths = new Map<string, Partial<Record<SpecialUse, string>>>()
  /** The last folder list of each account, for Gmail labels and for searching every folder. */
  private mailboxLists = new Map<string, MailboxInfo[]>()
  private inboxTimers = new Map<string, NodeJS.Timeout>()
  /** Folders (account|path|uidValidity) synced since the app started; only those report "Downloading N new messages". */
  private syncedThisSession = new Set<string>()
  /** Folders (account|path) being synced right now; the cache is not trimmed under them. */
  private syncing = new Set<string>()
  /** Opened messages saved since the cache was last trimmed. */
  private bodiesSaved = 0
  /** What the last LIST-STATUS said about each folder (account|path), and when. Dropped when this app changes the folder. */
  private statuses = new Map<string, { at: number; status: FolderStatus }>()
  /** Raw source of the last opened message, so saving an attachment doesn't download it again. */
  private lastSource: { key: string; source: Buffer } | null = null
  /** Highest inbox UID already announced per account|uidValidity, for new-mail notifications. */
  private announced = new Map<string, number>()
  private uploads = new Map<string, Upload>()
  /** Old draft versions that could not be removed yet, retried with the account's next draft change. */
  private staleDrafts = new Map<string, Set<number>>()
  private tokens = new GoogleTokens()
  /** Accounts waiting to reconnect after their connection dropped, and how many tries failed so far. */
  private reconnects = new Map<string, NodeJS.Timeout>()
  private reconnectTries = new Map<string, number>()

  constructor(
    private store: Store,
    private cache: MailCache,
    private emit: (e: MailChangedEvent) => void,
    private progress: (e: MailProgressEvent) => void = () => {},
    /** Unread messages that arrived in an inbox since the last check. */
    private arrived: (accountId: string, messages: MessageSummary[]) => void = () => {}
  ) {}

  /** Sees every reply WinMail fetches, from any folder, so Waiting for notices answers without a search. */
  private replyWatch: (rows: ReplyCandidate[]) => void = () => {}

  /** What Batched delivery holds right now; null while it is off. */
  private holdRule: () => HoldRule | null = () => null
  /** Held Inbox UIDs per account, remembered while the Inbox and the rule stay the same. */
  private heldMemo = new Map<string, { key: string; uids: number[]; at: number }>()

  holdBy(fn: () => HoldRule | null): void {
    this.holdRule = fn
  }

  /** Told when an account's Inbox gets new mail (IMAP EXISTS), for Newsletter magazine. */
  private inboxGrew: (accountId: string) => void = () => {}

  watchInbox(fn: (accountId: string) => void): void {
    this.inboxGrew = fn
  }

  watchReplies(fn: (rows: ReplyCandidate[]) => void): void {
    this.replyWatch = fn
  }

  // ---------- Connections ----------

  /** Password or a fresh access token; also used for the account's contacts server. */
  async credentials(accountId: string): Promise<Creds> {
    return this.creds(this.store.getAccount(accountId))
  }

  private async creds(acc: Account): Promise<Creds> {
    const secret = this.store.getPassword(acc.id)
    if (acc.auth !== 'oauth') return { ...acc, password: secret }
    return { ...acc, accessToken: await this.tokens.get(acc.id, secret, acc.oauthClientId) }
  }

  private async client(accountId: string): Promise<ImapFlow> {
    const existing = this.clients.get(accountId)
    if (existing?.usable) return existing
    const inflight = this.pending.get(accountId)
    if (inflight) return inflight

    const p = (async () => {
      const acc = this.store.getAccount(accountId)
      const c = imapClient(await this.creds(acc))
      c.on('error', (err) => console.error(`[imap ${acc.email}]`, err.message))
      c.on('close', () => {
        if (this.clients.get(accountId) !== c) return
        this.clients.delete(accountId)
        // Dropped by the server or the network, not by WinMail: open it again so IDLE keeps watching the Inbox.
        this.scheduleReconnect(accountId)
      })
      c.on('exists', (d) => {
        this.emit({ accountId, path: d.path })
        if (d.path === this.inboxOf(accountId)) {
          void this.checkArrived(accountId)
          this.inboxGrew(accountId)
        }
      })
      try {
        await c.connect()
      } catch (err) {
        if (isAuthError(err)) this.tokens.forget(accountId)
        throw new Error(friendlyError(err, acc.auth === 'oauth'))
      }
      this.clients.set(accountId, c)
      return c
    })().finally(() => this.pending.delete(accountId))

    this.pending.set(accountId, p)
    return p
  }

  /**
   * Opens the account's connection if it has none and selects the Inbox, so IDLE watches it again, then tells the
   * window to reload. A failure (other than a refused sign-in) tries again later; offline, the network's return does.
   */
  async watch(accountId: string): Promise<void> {
    if (!this.store.listAccounts().some((a) => a.id === accountId && a.enabled)) return
    if (!net.isOnline()) return
    try {
      const c = await this.client(accountId)
      const inbox = this.inboxOf(accountId)
      if (!c.mailbox || c.mailbox.path !== inbox) (await c.getMailboxLock(inbox)).release()
      this.reconnectTries.delete(accountId)
      this.emit({ accountId, path: inbox })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[imap] could not reconnect:`, message)
      if (errorKind(message) === 'auth') return
      this.reconnectTries.set(accountId, (this.reconnectTries.get(accountId) ?? 0) + 1)
      this.scheduleReconnect(accountId)
    }
  }

  private scheduleReconnect(accountId: string): void {
    if (this.reconnects.has(accountId)) return
    const tries = this.reconnectTries.get(accountId) ?? 0
    const t = setTimeout(() => {
      this.reconnects.delete(accountId)
      void this.watch(accountId)
    }, RECONNECT_MS[Math.min(tries, RECONNECT_MS.length - 1)])
    this.reconnects.set(accountId, t)
  }

  private cancelReconnect(accountId: string): void {
    clearTimeout(this.reconnects.get(accountId))
    this.reconnects.delete(accountId)
    this.reconnectTries.delete(accountId)
  }

  /**
   * After sleep or when the network comes back. Connections that still look open may be dead (the socket went
   * away with the network), so they are dropped without waiting for the server; then every enabled account
   * reconnects and IDLE watches its Inbox again.
   */
  reconnectAll(): void {
    for (const acc of this.store.listAccounts()) {
      this.cancelReconnect(acc.id)
      const c = this.clients.get(acc.id)
      this.clients.delete(acc.id)
      c?.close()
      const upload = this.uploads.get(acc.id)
      this.uploads.delete(acc.id)
      if (upload) {
        clearTimeout(upload.idle)
        void upload.client.then((u) => u.close()).catch(() => {})
      }
      if (acc.enabled) void this.watch(acc.id)
    }
  }

  async disconnect(accountId: string): Promise<void> {
    this.cancelReconnect(accountId)
    const c = this.clients.get(accountId)
    this.clients.delete(accountId)
    this.specialPaths.delete(accountId)
    this.mailboxLists.delete(accountId)
    clearTimeout(this.inboxTimers.get(accountId))
    this.inboxTimers.delete(accountId)
    if (this.lastSource?.key.startsWith(`${accountId}|`)) this.lastSource = null
    const upload = this.uploads.get(accountId)
    this.uploads.delete(accountId)
    if (upload) {
      clearTimeout(upload.idle)
      void upload.client.then((u) => u.logout()).catch(() => {})
    }
    try {
      await c?.logout()
    } catch {
      c?.close()
    }
  }

  async disconnectAll(): Promise<void> {
    const ids = new Set([...this.clients.keys(), ...this.uploads.keys()])
    await Promise.all([...ids].map((id) => this.disconnect(id)))
  }

  /**
   * Runs `fn` on a second connection, used for draft saves and Sent copies. Uploads can be
   * large and drafts are saved often; on the main connection they would block reading mail
   * and move IDLE off the inbox. The connection closes after a minute without work.
   */
  private async withUpload<T>(accountId: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    let u = this.uploads.get(accountId)
    if (u && !(await u.client.then((c) => c.usable, () => false))) {
      if (this.uploads.get(accountId) === u) this.uploads.delete(accountId)
      u = undefined
    }
    if (!u) {
      u = { client: this.connectUpload(accountId), active: 0 }
      this.uploads.set(accountId, u)
    }
    const entry = u
    clearTimeout(entry.idle)
    entry.active++
    try {
      return await fn(await entry.client)
    } finally {
      entry.active--
      if (!entry.active) {
        entry.idle = setTimeout(() => {
          if (this.uploads.get(accountId) === entry) this.uploads.delete(accountId)
          void entry.client.then((c) => c.logout()).catch(() => {})
        }, UPLOAD_IDLE_MS)
      }
    }
  }

  private async connectUpload(accountId: string): Promise<ImapFlow> {
    const acc = this.store.getAccount(accountId)
    const c = imapClient(await this.creds(acc))
    c.on('error', (err) => console.error(`[imap upload ${acc.email}]`, err.message))
    try {
      await c.connect()
    } catch (err) {
      if (isAuthError(err)) this.tokens.forget(accountId)
      throw new Error(friendlyError(err, acc.auth === 'oauth'))
    }
    return c
  }

  /**
   * Runs `fn` with the folder selected. `uidValidity` is what the caller knew the folder's UIDs under: when the
   * server has renumbered it since, the UIDs the caller holds are about other messages, so nothing is done.
   */
  private async withMailbox<T>(accountId: string, path: string, fn: (c: ImapFlow) => Promise<T>, uidValidity?: string) {
    const c = await this.client(accountId)
    const lock = await c.getMailboxLock(path)
    try {
      if (uidValidity !== undefined) this.checkValidity(accountId, path, c, uidValidity)
      return await fn(c)
    } finally {
      lock.release()
      this.scheduleInboxReturn(accountId, c, path)
    }
  }

  private checkValidity(accountId: string, path: string, c: ImapFlow, known: string): void {
    const live = String(c.mailbox && c.mailbox.uidValidity)
    if (live === known) return
    const saved = this.cache.state(accountId, path)?.uidValidity
    if (saved && saved !== live) this.cache.wipeFolder(accountId, path)
    this.emit({ accountId, path, reset: true })
    throw new Error('This folder changed on the server. It has been reloaded; try again.')
  }

  /**
   * IMAP IDLE only reports changes in the selected mailbox, so after work in another
   * folder go back to the inbox, otherwise new mail only shows up on the periodic check.
   */
  private scheduleInboxReturn(accountId: string, c: ImapFlow, path: string): void {
    clearTimeout(this.inboxTimers.get(accountId))
    this.inboxTimers.delete(accountId)
    const inbox = this.inboxOf(accountId)
    if (path === inbox) return
    const t = setTimeout(() => {
      this.inboxTimers.delete(accountId)
      if (!c.usable || this.clients.get(accountId) !== c || (c.mailbox && c.mailbox.path === inbox)) return
      c.getMailboxLock(inbox)
        .then((l) => l.release())
        .catch((err) => console.error(`[imap] could not reselect inbox:`, err.message))
    }, INBOX_RETURN_MS)
    this.inboxTimers.set(accountId, t)
  }

  // ---------- Accounts ----------

  async test(input: Creds): Promise<TestResult> {
    const imap = imapClient(input)
    imap.on('error', () => {})
    try {
      await imap.connect()
      await imap.logout()
    } catch (err) {
      imap.close()
      return { ok: false, stage: 'imap', error: friendlyError(err, !!input.accessToken) }
    }
    const smtp = smtpTransport(input)
    try {
      await smtp.verify()
    } catch (err) {
      return { ok: false, stage: 'smtp', error: friendlyError(err, !!input.accessToken) }
    } finally {
      smtp.close()
    }
    return { ok: true }
  }

  private async testGoogle(c: Creds): Promise<void> {
    const res = await this.test(c)
    if (!res.ok) {
      const where = res.stage === 'smtp' ? 'Outgoing server (SMTP)' : 'Incoming server (IMAP)'
      throw new Error(`${where}: ${res.error}`)
    }
  }

  async addGoogleAccount(): Promise<AddGoogleResult> {
    const g = await googleSignIn()
    const existing = this.store.listAccounts()
    const same = existing.find((a) => a.email.toLowerCase() === g.email.toLowerCase())
    // Already added: sign that account in again (this also moves an app-password account to OAuth).
    if (same) return { account: await this.renewGoogle(same, g), renewed: true }
    const p = getProvider('gmail')
    const input: AccountInput = {
      provider: 'gmail',
      auth: 'oauth',
      oauthClientId: g.clientId,
      description: existing.some((a) => a.description === p.name) ? `${p.name} (${g.email})` : p.name,
      name: g.name,
      email: g.email,
      username: g.email,
      enabled: true,
      imap: p.imap!,
      smtp: p.smtp!,
      password: g.refreshToken
    }
    await this.testGoogle({ ...input, accessToken: g.accessToken })
    const acc = this.store.addAccount(input)
    this.tokens.remember(acc.id, g.accessToken, g.expiresAt)
    return { account: acc, renewed: false }
  }

  async reauthGoogleAccount(accountId: string): Promise<Account> {
    const acc = this.store.getAccount(accountId)
    const g = await googleSignIn(acc.email)
    if (g.email.toLowerCase() !== acc.email.toLowerCase()) {
      throw new Error(`You signed in as ${g.email}. Sign in as ${acc.email} instead.`)
    }
    return this.renewGoogle(acc, g)
  }

  private async renewGoogle(acc: Account, g: GoogleSignIn): Promise<Account> {
    const next: Account = { ...acc, auth: 'oauth', username: g.email, oauthClientId: g.clientId }
    await this.testGoogle({ ...next, accessToken: g.accessToken })
    const saved = this.store.updateAccount({ account: next, password: g.refreshToken }, 'oauth')
    await this.disconnect(acc.id)
    this.tokens.remember(acc.id, g.accessToken, g.expiresAt)
    return saved
  }

  // ---------- Mailboxes ----------

  async listMailboxes(accountId: string): Promise<MailboxInfo[]> {
    const c = await this.client(accountId)
    const list = await c.list({ statusQuery: { unseen: true, messages: true, uidNext: true, uidValidity: true, highestModseq: true } })
    const selectable = list.filter((l) => l.listed !== false && !l.flags.has('\\Noselect'))
    const paths = new Set(selectable.map((l) => l.path))

    const special: Partial<Record<SpecialUse, string>> = {}
    const depthOf = (l: ListResponse) => {
      // Count only ancestors we actually show, so "[Gmail]/Sent Mail" sits at the top level.
      const parts = l.path.split(l.delimiter || '/')
      let d = 0
      for (let i = 1; i < parts.length; i++) {
        if (paths.has(parts.slice(0, i).join(l.delimiter))) d++
      }
      return d
    }

    const states = new Map<string, FolderStatus>()
    const now = Date.now()
    const out = selectable.map((l): MailboxInfo => {
      const status = folderStatus(l.status)
      if (status) {
        states.set(l.path, status)
        this.statuses.set(`${accountId}|${l.path}`, { at: now, status })
      } else this.statuses.delete(`${accountId}|${l.path}`)
      const use =
        l.path.toUpperCase() === 'INBOX'
          ? 'inbox'
          : l.name === SNOOZE_FOLDER
            ? 'snoozed'
            : l.name === NEWSLETTER_FOLDER && (!l.parentPath || l.parentPath.toUpperCase() === 'INBOX')
              ? 'newsletters'
              : (SPECIAL[l.specialUse ?? ''] ?? null)
      if (use && !special[use]) special[use] = l.path
      return {
        path: l.path,
        name: use ? SPECIAL_NAME[use] : l.name,
        specialUse: use,
        unseen: l.status?.unseen ?? 0,
        depth: use ? 0 : depthOf(l)
      }
    })
    this.specialPaths.set(accountId, special)

    const rank = (m: MailboxInfo) => (m.specialUse ? SPECIAL_ORDER.indexOf(m.specialUse) : 99)
    const sorted = out.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path))
    this.cache.saveMailboxes(accountId, sorted, states)
    this.mailboxLists.set(accountId, sorted)
    return this.withoutHeld(accountId, sorted, states)
  }

  /** The folder list as last saved on this PC, held mail left out of the Inbox count as far as the saved rows tell. */
  cachedMailboxes(accountId: string): MailboxInfo[] | null {
    const list = this.cache.mailboxes(accountId)
    const rule = this.holdRule()
    if (!list || !rule) return list
    return list.map((b) => {
      if (b.specialUse !== 'inbox') return b
      const held = this.heldFromCache(accountId, b.path, rule).length
      return { ...b, unseen: Math.max(0, b.unseen - held), held }
    })
  }

  /** Batched delivery: unread Inbox mail that is held does not count, and the Inbox says how much is held. */
  private async withoutHeld(accountId: string, list: MailboxInfo[], states: Map<string, FolderStatus>): Promise<MailboxInfo[]> {
    const rule = this.holdRule()
    const inbox = list.find((b) => b.specialUse === 'inbox')
    if (!rule || !inbox) return list
    let held: number[] = []
    if (inbox.unseen > 0) {
      const st = states.get(inbox.path)
      try {
        const status = st && `${st.uidValidity}|${st.uidNext}|${inbox.unseen}|${st.highestModseq ?? ''}`
        held = await this.heldUids(accountId, inbox.path, rule, status ?? null)
      } catch (err) {
        console.error('[delivery] could not read held mail:', err instanceof Error ? err.message : err)
        held = this.heldFromCache(accountId, inbox.path, rule).map((m) => m.uid)
      }
    }
    return list.map((b) => (b === inbox ? { ...b, unseen: Math.max(0, b.unseen - held.length), held: held.length } : b))
  }

  /** Held messages among the Inbox rows saved on this PC. */
  private heldFromCache(accountId: string, inbox: string, rule: HoldRule): MessageSummary[] {
    return (this.cache.window(accountId, inbox, 500)?.messages ?? []).filter((m) => isHeld(m, rule))
  }

  /**
   * UIDs of the held messages in an account's Inbox: unread ones the server received after the last Delivery, from
   * neither a VIP nor the user. `status` (UIDVALIDITY, UIDNEXT, the unread count and HIGHESTMODSEQ) lets the answer
   * be reused until the Inbox changes, for at most `HELD_MEMO_MS`.
   */
  private async heldUids(accountId: string, inbox: string, rule: HoldRule, status: string | null): Promise<number[]> {
    const key = status && `${status}|${rule.deliveredUntil}|${rule.vips.join(',')}|${rule.own.join(',')}`
    const memo = this.heldMemo.get(accountId)
    if (key && memo?.key === key && Date.now() - memo.at < HELD_MEMO_MS) return memo.uids
    const uids = await this.withMailbox(accountId, inbox, async (c) => {
      const rows = await this.unreadSince(c, rule.deliveredUntil)
      return rows.filter((r) => isHeld(r, rule)).map((r) => r.uid)
    })
    if (key) this.heldMemo.set(accountId, { key, uids, at: Date.now() })
    return uids
  }

  /**
   * Unread messages of the selected folder the server received after `after`: SEARCH SINCE works in whole days (in
   * the server's time zone), so it asks from the day before and the exact time is checked here. Only what holding needs.
   */
  private async unreadSince(c: ImapFlow, after: string): Promise<(Holdable & { uid: number })[]> {
    if (!c.mailbox || !c.mailbox.exists) return []
    const since = new Date(Date.parse(after) - 24 * 60 * 60_000)
    const found = await c.search({ seen: false, since }, { uid: true })
    if (!Array.isArray(found) || !found.length) return []
    if (found.length > MAX_HELD_SCAN) {
      console.warn(`[delivery] ${found.length} unread messages since the last Delivery; only the newest ${MAX_HELD_SCAN} can be held`)
    }
    const newest = found.sort((a, b) => b - a).slice(0, MAX_HELD_SCAN)
    const rows = await c.fetchAll(packUids(newest), { uid: true, flags: true, envelope: true, internalDate: true }, { uid: true })
    const start = Date.parse(after)
    return rows
      .filter((r) => r.internalDate && new Date(r.internalDate).getTime() > start)
      .map((r) => {
        // Holding goes by arrival; a malformed Date header must not stop the check.
        const arrivedAt = new Date(r.internalDate!).toISOString()
        return {
          uid: r.uid,
          seen: r.flags?.has('\\Seen') ?? false,
          from: toAddresses(r.envelope?.from)[0] ?? { name: '', email: '' },
          date: arrivedAt,
          arrivedAt
        }
      })
  }

  /**
   * For a Delivery's record: the unread Inbox messages that arrived after `after` and up to `until`, from neither a
   * VIP nor the user, with previews. Newest first.
   */
  async heldBetween(accountId: string, after: string, until: string, rule: HoldRule): Promise<MessageSummary[]> {
    const inbox = (await this.specialPath(accountId, 'inbox')) ?? 'INBOX'
    const end = Date.parse(until)
    return this.withMailbox(accountId, inbox, async (c) => {
      const rows = await this.unreadSince(c, after)
      const uids = rows.filter((r) => Date.parse(r.arrivedAt!) <= end && isHeld(r, { ...rule, deliveredUntil: after })).map((r) => r.uid)
      if (!uids.length) return []
      const facts = new Map<number, BriefFacts>()
      const list = await this.fetchSummaries(c, accountId, inbox, packUids(uids), true, facts)
      return list.map((m) => ({ ...m, ...facts.get(m.uid) }))
    })
  }

  private async specialPath(accountId: string, use: SpecialUse): Promise<string | undefined> {
    if (!this.specialPaths.has(accountId)) await this.listMailboxes(accountId)
    return this.specialPaths.get(accountId)?.[use]
  }

  // ---------- Messages ----------

  private inboxOf(accountId: string): string {
    return this.specialPaths.get(accountId)?.inbox ?? 'INBOX'
  }

  /**
   * The newest `limit` messages of a folder. Mail already saved on this PC is not downloaded again: the server is
   * asked which of its messages are new, which are gone and which flags changed.
   */
  async listMessages(accountId: string, path: string, limit = 60): Promise<MessageSummary[]> {
    const unchanged = this.unchanged(accountId, path, limit)
    if (unchanged) return unchanged
    const { list, fresh } = await this.withMailbox(accountId, path, async (c) => {
      const mb = c.mailbox
      if (!mb) return { list: [], fresh: [] }

      // What the server looked like at the start; the saved copy is stamped with this, not with what it is at the end.
      const snap: SnapState = {
        uidValidity: String(mb.uidValidity),
        uidNext: mb.uidNext,
        messages: mb.exists,
        modseq: c.enabled.has('CONDSTORE') && !mb.noModseq && mb.highestModseq !== undefined ? String(mb.highestModseq) : null
      }
      this.cache.ensureFolder(accountId, path)
      const st = this.cache.state(accountId, path)
      // The UIDs were renumbered since last time: what the window showed is about other messages now.
      if (st?.uidValidity && st.uidValidity !== snap.uidValidity) this.emit({ accountId, path, reset: true })
      const box = `${accountId}|${path}|${snap.uidValidity}`
      const busy = `${accountId}|${path}`
      this.syncing.add(busy)
      let list: MessageSummary[]
      try {
        if (!mb.exists) {
          this.cache.replaceWindow(accountId, path, st?.gen ?? -1, [], snap)
          list = []
        } else {
          list = await this.syncFolder(c, accountId, path, limit, snap, st, box)
        }
      } finally {
        this.syncing.delete(busy)
      }
      this.syncedThisSession.add(box)
      const fresh = mb.exists && path === this.inboxOf(accountId) ? await this.unannounced(c, accountId) : []
      return { list, fresh }
    })
    if (fresh.length) this.arrived(accountId, fresh)
    return list
  }

  /** Keeps the saved copy from growing without end; see `MailCache.trim`. */
  trimCache(): void {
    this.cache.trim(this.syncing)
  }

  /**
   * A folder whose saved list is still right needs no connection at all: the last LIST-STATUS (seconds old) says
   * nothing was added, removed or flagged since the saved list was made. Only for servers with CONDSTORE, and not
   * for the inbox, which is selected anyway for IDLE and for new-mail notifications.
   */
  private unchanged(accountId: string, path: string, limit: number): MessageSummary[] | null {
    if (path === this.inboxOf(accountId)) return null
    const s = this.statuses.get(`${accountId}|${path}`)
    if (!s || Date.now() - s.at > STATUS_FRESH_MS || s.status.highestModseq === undefined) return null
    const st = this.cache.state(accountId, path)
    if (!st || st.floor === null || st.modseq === null) return null
    if (st.uidValidity !== s.status.uidValidity || st.uidNext !== s.status.uidNext || st.messages !== s.status.messages) return null
    if (BigInt(s.status.highestModseq) > BigInt(st.modseq)) return null
    if (st.count < Math.min(limit, s.status.messages)) return null
    return this.cache.window(accountId, path, limit)?.messages ?? null
  }

  /** Brings the saved list of a folder up to date and returns its newest `limit` messages. */
  private async syncFolder(
    c: ImapFlow,
    accountId: string,
    path: string,
    limit: number,
    snap: SnapState,
    st: FolderState | null,
    box: string
  ): Promise<MessageSummary[]> {
    const gen = st?.gen ?? -1
    // First visit, a renumbered folder, or too much new mail to be worth sorting through: start the window again.
    const fullWindow = async () => {
      const exists = c.mailbox ? c.mailbox.exists : snap.messages
      const list = await this.fetchSummaries(c, accountId, path, `${Math.max(1, exists - limit + 1)}:*`, false)
      this.cache.replaceWindow(accountId, path, gen, list, snap)
      return list
    }
    if (!st || st.floor === null || st.uidValidity !== snap.uidValidity) return fullWindow()
    const floor = st.floor

    // Which of the server's messages in the saved range are new, and which saved ones are gone.
    const found = await c.search({ uid: `${floor}:*` }, { uid: true })
    // False means the server refused, which says nothing about what is in the folder; never read it as "empty".
    if (!Array.isArray(found)) throw new Error('The server could not list this folder. Try again.')
    const server = found.filter((u) => u >= floor) // "N:*" also returns the last message when N is past the end
    const saved = this.cache.uids(accountId, path, floor)
    const there = new Set(server)
    const have = new Set(saved)
    const remove = saved.filter((u) => !there.has(u))
    const missing = server.filter((u) => !have.has(u))
    if (missing.length > Math.max(limit, MAX_NEW_MESSAGES)) return fullWindow()

    const incoming = this.syncedThisSession.has(box) ? missing.filter((u) => u >= (st.uidNext ?? 0)).length : 0
    if (incoming) this.progress({ accountId, path, incoming })
    try {
      const upsert = missing.length ? await this.fetchSummaries(c, accountId, path, packUids(missing), true) : []

      // "Load more": the saved range is shorter than asked for and the server has older mail.
      let newFloor = floor
      const exists = c.mailbox ? c.mailbox.exists : 0
      if (server.length < limit && exists > server.length) {
        // One row of overlap proves the answer reaches the saved range; a gap from a shifted numbering is
        // found and filled by the next sync, whose list of UIDs covers everything from the new floor up.
        const end = Math.min(exists, exists - server.length + 1)
        const older = await this.fetchSummaries(c, accountId, path, `${Math.max(1, exists - limit + 1)}:${end}`, false)
        const below = older.filter((m) => m.uid < floor)
        // Only if the answer reaches the saved range is nothing missing in between.
        if (below.length && older.some((m) => m.uid >= floor)) {
          upsert.push(...below)
          newFloor = Math.min(...below.map((m) => m.uid))
        }
      }

      const { flags, modseq } = await this.readFlags(c, accountId, path, newFloor, st, snap)
      const ok = this.cache.applySync(accountId, path, gen, {
        upsert,
        remove,
        flags,
        floor: newFloor,
        snap: { ...snap, modseq }
      })
      const saved2 = ok ? this.cache.window(accountId, path, limit) : null
      return saved2 ? saved2.messages : this.merged(accountId, path, limit, upsert, remove, flags)
    } finally {
      if (incoming) this.progress({ accountId, path, incoming: 0 })
    }
  }

  /**
   * Current flags of the saved range, and the CHANGEDSINCE checkpoint to store. With CONDSTORE only messages that
   * changed since the last checkpoint come back. The checkpoint is never read from the connection after the fetch:
   * it is the state at the start (before anything was fetched), or a modseq that really came back.
   */
  private async readFlags(
    c: ImapFlow,
    accountId: string,
    path: string,
    floor: number,
    st: FolderState,
    snap: SnapState
  ): Promise<{ flags: FlagRow[]; modseq: string | null }> {
    const range = `${floor}:*`
    const gmail = this.isGmail(accountId)
    const folderLabel = this.labelFolder(accountId, path)
    type Row = { uid: number; flags: Set<string>; labels?: Set<string> }
    const usable = (rows: { uid?: number; flags?: Set<string>; labels?: Set<string> }[]) =>
      rows.filter((r): r is Row => r.uid !== undefined && r.uid >= floor && !!r.flags)
    const toFlags = (rows: Row[]) =>
      rows.map((r) => ({
        uid: r.uid,
        seen: r.flags.has('\\Seen'),
        flagged: r.flags.has('\\Flagged'),
        // A Gmail row without X-GM-LABELS keeps the labels saved for it.
        labels: gmail ? (r.labels ? gmailLabels(r.labels, folderLabel) : undefined) : keywordLabels(r.flags)
      }))
    const query = { uid: true, flags: true, labels: gmail }
    if (snap.modseq !== null && st.modseq !== null) {
      const rows = await c.fetchAll(range, query, { uid: true, changedSince: BigInt(st.modseq) })
      const good = usable(rows)
      let next = BigInt(st.modseq) > BigInt(snap.modseq) ? BigInt(st.modseq) : BigInt(snap.modseq)
      for (const r of rows) if (r.uid !== undefined && r.uid >= floor && r.modseq !== undefined && r.modseq > next) next = r.modseq
      // A row without a UID cannot be applied; keep the old checkpoint so that change comes again.
      return { flags: toFlags(good), modseq: rows.some((r) => r.uid === undefined) ? st.modseq : String(next) }
    }
    const rows = await c.fetchAll(range, query, { uid: true })
    return { flags: toFlags(usable(rows)), modseq: snap.modseq }
  }

  /** The saved list with a sync applied in memory, for when it could not be written. */
  private merged(
    accountId: string,
    path: string,
    limit: number,
    upsert: MessageSummary[],
    remove: number[],
    flags: FlagRow[]
  ): MessageSummary[] {
    const rows = new Map((this.cache.window(accountId, path, 100_000)?.messages ?? []).map((m) => [m.uid, m]))
    for (const u of remove) rows.delete(u)
    for (const m of upsert) rows.set(m.uid, m)
    for (const f of flags) {
      const m = rows.get(f.uid)
      if (m) rows.set(f.uid, { ...m, seen: f.seen, flagged: f.flagged, labels: f.labels ?? m.labels })
    }
    return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit)
  }

  /**
   * Unread inbox messages newer than the last ones announced. The first look at an inbox
   * starts from what was there when it was selected, so old unread mail is never announced.
   */
  private async unannounced(c: ImapFlow, accountId: string): Promise<MessageSummary[]> {
    const mb = c.mailbox
    if (!mb) return []
    const key = `${accountId}|${mb.uidValidity}`
    const last = this.announced.get(key) ?? mb.uidNext - 1
    this.announced.set(key, last)
    const found = await c.search({ uid: `${last + 1}:*` }, { uid: true })
    const uids = (found || []).filter((u) => u > last)
    if (!uids.length) return []
    this.announced.set(key, Math.max(...uids))
    const list = await this.fetchSummaries(c, accountId, mb.path, uids.join(','), true)
    return list.filter((m) => !m.seen)
  }

  private async checkArrived(accountId: string): Promise<void> {
    try {
      const fresh = await this.withMailbox(accountId, this.inboxOf(accountId), (c) => this.unannounced(c, accountId))
      if (fresh.length) this.arrived(accountId, fresh)
    } catch (err) {
      console.error('[imap] new mail check failed:', err instanceof Error ? err.message : err)
    }
  }

  /** Server-side search, newest first. Google accounts take Gmail search operators. */
  async search(accountId: string, path: string, query: string, limit = 60): Promise<MessageSummary[]> {
    const gmail = this.store.getAccount(accountId).provider === 'gmail'
    const q: SearchObject = gmail
      ? { gmraw: query }
      : { or: [{ from: query }, { to: query }, { subject: query }, { body: query }] }
    return this.withMailbox(accountId, path, async (c) => {
      if (!c.mailbox || !c.mailbox.exists) return []
      const uids = (await c.search(q, { uid: true })) || []
      if (!uids.length) return []
      const newest = uids.sort((a, b) => b - a).slice(0, limit)
      const found = await this.fetchSummaries(c, accountId, path, newest.join(','), true)
      // A Gmail category tab is painted from the last result next time.
      if (gmail && CATEGORY_QUERY.test(query)) this.cache.saveView(accountId, path, query, found, String(c.mailbox && c.mailbox.uidValidity))
      return found
    })
  }

  /**
   * A structured search (AI search and its chips): Gmail operators on Google accounts, IMAP SEARCH elsewhere,
   * in `path` or the folder `query.folder` names. Newest first.
   */
  async searchQuery(accountId: string, path: string, query: MailQuery, limit = 60): Promise<MessageSummary[]> {
    const gmail = this.store.getAccount(accountId).provider === 'gmail'
    const raw = gmail ? toGmailQuery(query) : ''
    const criteria: SearchObject = gmail ? (raw ? { gmraw: raw } : { all: true }) : toImapSearch(query)
    const check = !gmail && imapNeedsCheck(query)
    const found: MessageSummary[] = []
    for (const box of await this.queryFolders(accountId, path, query, gmail)) {
      const list = await this.withMailbox(accountId, box, async (c) => {
        if (!c.mailbox || !c.mailbox.exists) return []
        const uids = (await c.search(criteria, { uid: true })) || []
        if (!uids.length) return []
        // Attachments and categories are checked after fetching, so look at more than will be shown.
        const newest = uids.sort((a, b) => b - a).slice(0, check ? limit * 4 : limit)
        const rows = await this.fetchSummaries(c, accountId, box, newest.join(','), true)
        return check ? rows.filter((m) => keepImap(query, m)) : rows
      })
      found.push(...list)
    }
    return found.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit)
  }

  /** The folders a structured search looks in: the open one, or the account's folder with that role. */
  private async queryFolders(accountId: string, path: string, query: MailQuery, gmail: boolean): Promise<string[]> {
    const folder = query.folder
    if (!folder) return [path]
    if (folder === 'inbox') {
      await this.specialPath(accountId, 'inbox')
      return [this.inboxOf(accountId)]
    }
    if (folder === 'all') {
      const all = await this.specialPath(accountId, 'all')
      if (all) return [all]
      if (gmail) return [path]
      const paths = [this.inboxOf(accountId), await this.specialPath(accountId, 'archive'), await this.specialPath(accountId, 'sent')]
      return [...new Set(paths.filter((p): p is string => !!p))]
    }
    const special = await this.specialPath(accountId, folder)
    return special ? [special] : []
  }

  /** The whole Gmail conversation, including your replies, from All Mail. */
  async listThread(accountId: string, threadId: string): Promise<MessageSummary[]> {
    if (this.store.getAccount(accountId).provider !== 'gmail') return []
    const all = await this.specialPath(accountId, 'all')
    if (!all) return []
    return this.withMailbox(accountId, all, async (c) => {
      const uids = (await c.search({ threadId }, { uid: true })) || []
      return uids.length ? this.fetchSummaries(c, accountId, all, uids.join(','), true) : []
    })
  }

  private async fetchSummaries(
    c: ImapFlow,
    accountId: string,
    path: string,
    range: string,
    byUid: boolean,
    /** Filled with what the Brief reads from each message's headers and structure, by UID. */
    facts?: Map<number, BriefFacts>
  ): Promise<MessageSummary[]> {
    const mb = c.mailbox
    if (!mb) return []
    const gmail = this.isGmail(accountId)
    const folderLabel = this.labelFolder(accountId, path)
    const rows = onlyAsked(
      await c.fetchAll(
        range,
        {
          uid: true,
          envelope: true,
          flags: true,
          labels: gmail,
          internalDate: true,
          bodyStructure: true,
          threadId: true,
          headers: SUMMARY_HEADERS
        },
        { uid: byUid }
      ),
      byUid ? range : null
    )

    const cacheKey = (uid: number) => `${accountId}|${path}|${mb.uidValidity}|${uid}`

    // Previews of messages saved on this PC are not downloaded again.
    const saved = this.cache.previews(accountId, path, rows.filter((r) => !this.previews.has(cacheKey(r.uid))).map((r) => r.uid), String(mb.uidValidity))
    for (const [uid, preview] of saved) this.previews.set(cacheKey(uid), preview)

    // Fetch the first ~3 KB of the text part for previews, grouped by part id.
    const groups = new Map<string, number[]>()
    const partInfo = new Map<number, TextPart>()
    for (const r of rows) {
      if (this.previews.has(cacheKey(r.uid))) continue
      const tp = findTextPart(r.bodyStructure)
      if (!tp) continue
      partInfo.set(r.uid, tp)
      groups.set(tp.part, [...(groups.get(tp.part) ?? []), r.uid])
    }
    for (const [part, uids] of groups) {
      const got = await c.fetchAll(
        uids.join(','),
        { uid: true, bodyParts: [{ key: part, maxLength: 3072 }] },
        { uid: true }
      )
      for (const m of got) {
        const info = partInfo.get(m.uid)
        const buf = m.bodyParts?.get(part) ?? [...(m.bodyParts?.values() ?? [])][0]
        if (!info || !buf) continue
        let text = decodeCharset(decodeTransfer(buf, info.encoding), info.charset)
        if (info.type === 'text/html') text = htmlToText(text)
        this.previews.set(cacheKey(m.uid), makePreview(text))
      }
    }
    // Maps iterate in insertion order, so the first keys are the oldest.
    for (const k of this.previews.keys()) {
      if (this.previews.size <= MAX_PREVIEWS) break
      this.previews.delete(k)
    }

    const replies: ReplyCandidate[] = []
    const list = rows
      .map((r): MessageSummary => {
        const env = r.envelope
        const date = env?.date ?? r.internalDate ?? new Date()
        const hdr = r.headers?.toString() ?? ''
        const from = toAddresses(env?.from)[0] ?? { name: '(Unknown)', email: '' }
        const subject = env?.subject || '(No Subject)'
        const parents = parentIds(hdr, env?.inReplyTo)
        const autoSubmitted = /^auto-submitted:\s*(?!no\b)\S/im.test(hdr) || /^x-auto(reply|respond):/im.test(hdr)
        facts?.set(r.uid, {
          hasInvite: hasInvite(r.bodyStructure),
          bulk: /^(list-id|list-unsubscribe):/im.test(hdr) || /^precedence:\s*(bulk|list|junk)/im.test(hdr),
          automatic: autoSubmitted
        })
        if (parents.length) {
          replies.push({
            accountId,
            parents,
            from: from.email,
            date: new Date(date).toISOString(),
            automatic: isAutomatic({ from: from.email, subject, autoSubmitted })
          })
        }
        return {
          key: `${accountId}|${path}|${r.uid}`,
          accountId,
          mailbox: path,
          uid: r.uid,
          from,
          to: toAddresses(env?.to),
          subject,
          preview: this.previews.get(cacheKey(r.uid)) ?? '',
          date: new Date(date).toISOString(),
          arrivedAt: r.internalDate ? new Date(r.internalDate).toISOString() : undefined,
          seen: r.flags?.has('\\Seen') ?? false,
          flagged: r.flags?.has('\\Flagged') ?? false,
          hasAttachments: hasAttachments(r.bodyStructure),
          messageId: env?.messageId || undefined,
          parents,
          threadId: r.threadId,
          uidValidity: String(mb.uidValidity),
          labels: gmail ? gmailLabels(r.labels, folderLabel) : keywordLabels(r.flags),
          category: categorize({
            email: from.email,
            subject,
            listId: /^list-id:/im.test(hdr),
            listUnsubscribe: /^list-unsubscribe:/im.test(hdr),
            bulk: /^precedence:\s*(bulk|list|junk)/im.test(hdr),
            automated: /^auto-submitted:\s*(?!no\b)\S/im.test(hdr)
          }),
          newsletter: newsletterFrom(hdr, from.email, subject, isReplyHeaders(hdr, env?.inReplyTo))
        }
      })
      .sort((a, b) => b.date.localeCompare(a.date))
    if (replies.length) {
      try {
        this.replyWatch(replies)
      } catch (err) {
        console.error('[waiting] reply watch failed:', err instanceof Error ? err.message : err)
      }
    }
    return list
  }

  /**
   * A message's body, read without marking it read (the body is fetched with BODY.PEEK). Whoever shows it marks it
   * read with `setFlags`, as Settings > General > Mark as read says.
   */
  async getMessage(accountId: string, path: string, uid: number, uidValidity?: string): Promise<MessageDetail> {
    // Opened before: no connection needed, so it works offline.
    const saved = this.cache.body(accountId, path, uid)
    const usable = saved && (uidValidity === undefined || saved.uidValidity === uidValidity)
    // Saved before WinMail read invitations: fetched again once so the event shows, or the saved copy if offline.
    const recheck = usable && saved.detail.invite === undefined && saved.detail.attachments.some(isCalendarAttachment)
    if (usable && !recheck) return saved.detail
    const fetched = this.fetchMessage(accountId, path, uid)
    return recheck ? fetched.catch(() => saved.detail) : fetched
  }

  private fetchMessage(accountId: string, path: string, uid: number): Promise<MessageDetail> {
    return this.withMailbox(accountId, path, async (c) => {
      const gmail = this.isGmail(accountId)
      const m = await c.fetchOne(
        String(uid),
        { uid: true, source: true, flags: true, labels: gmail, bodyStructure: true, internalDate: true, threadId: true },
        { uid: true }
      )
      if (!m || !m.source) throw new Error('Message not found. It may have been moved.')
      this.lastSource = { key: `${accountId}|${path}|${c.mailbox && c.mailbox.uidValidity}|${uid}`, source: m.source }
      const p = await simpleParser(m.source)

      const text = p.text ?? (p.html ? htmlToText(p.html) : '')
      const refs = p.references ? (Array.isArray(p.references) ? p.references : [p.references]) : []
      const detail: MessageDetail = {
        key: `${accountId}|${path}|${uid}`,
        accountId,
        mailbox: path,
        uid,
        from: parsedAddresses(p.from)[0] ?? { name: '(Unknown)', email: '' },
        to: parsedAddresses(p.to),
        cc: parsedAddresses(p.cc),
        bcc: parsedAddresses(p.bcc),
        replyTo: parsedAddresses(p.replyTo),
        subject: p.subject || '(No Subject)',
        preview: makePreview(text),
        date: (p.date ?? new Date(m.internalDate ?? Date.now())).toISOString(),
        arrivedAt: m.internalDate ? new Date(m.internalDate).toISOString() : undefined,
        seen: m.flags?.has('\\Seen') ?? false,
        flagged: m.flags?.has('\\Flagged') ?? false,
        hasAttachments: hasAttachments(m.bodyStructure),
        html: p.html || null,
        text,
        messageId: p.messageId ?? null,
        references: refs,
        parents: [...new Set([...refs, ...messageIds(p.inReplyTo)])],
        threadId: m.threadId,
        labels: gmail ? gmailLabels(m.labels, this.labelFolder(accountId, path)) : keywordLabels(m.flags),
        unsubscribe: parseUnsubscribe(p.headerLines),
        uidValidity: String(c.mailbox && c.mailbox.uidValidity),
        invite: this.inviteIn(accountId, p.attachments),
        attachments: p.attachments
          .map((a, index) => ({ a, index }))
          .filter(({ a }) => !a.related && !isInlineCalendar(a))
          .map(({ a, index }) => ({
            index,
            filename: a.filename || 'attachment',
            contentType: a.contentType,
            size: a.size
          }))
      }
      if (this.cache.saveBody(accountId, path, uid, detail, String(c.mailbox && c.mailbox.uidValidity)) && ++this.bodiesSaved % 50 === 0) {
        this.trimCache()
      }
      return detail
    })
  }

  async getSource(accountId: string, path: string, uid: number, uidValidity?: string): Promise<string> {
    return this.withMailbox(
      accountId,
      path,
      async (c) => {
        const m = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
        if (!m || !m.source) throw new Error('Message not found. It may have been moved.')
        return m.source.toString('utf8')
      },
      uidValidity
    )
  }

  async getAttachment(accountId: string, path: string, uid: number, index: number, uidValidity?: string) {
    return this.withMailbox(
      accountId,
      path,
      async (c) => {
        const key = `${accountId}|${path}|${c.mailbox && c.mailbox.uidValidity}|${uid}`
        let source = this.lastSource?.key === key ? this.lastSource.source : undefined
        if (!source) {
          const m = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
          if (!m || !m.source) throw new Error('Message not found.')
          source = m.source
        }
        const p = await simpleParser(source)
        const a = p.attachments[index]
        if (!a) throw new Error('Attachment not found.')
        return { filename: a.filename || 'attachment', content: a.content }
      },
      uidValidity
    )
  }

  // ---------- Calendar invitations ----------

  /** Your addresses on this account, for finding yourself among an event's guests. */
  private addressesOf(accountId: string): string[] {
    const acc = this.store.getAccount(accountId)
    return [...new Set([acc.email, acc.username].filter((a) => a.includes('@')).map((a) => a.toLowerCase()))]
  }

  /** A broken calendar part must never stop the message from opening. */
  private inviteIn(accountId: string, parts: { contentType: string; filename?: string; content: Buffer }[]) {
    try {
      const text = findCalendarPart(parts)
      return text ? parseInvite(text, this.addressesOf(accountId)) : null
    } catch (err) {
      console.error('[calendar] could not read the invitation:', err instanceof Error ? err.message : err)
      return null
    }
  }

  /** The message's iCalendar text, from the server. */
  private async calendarText(accountId: string, path: string, uid: number, uidValidity?: string): Promise<string> {
    return this.withMailbox(
      accountId,
      path,
      async (c) => {
        const key = `${accountId}|${path}|${c.mailbox && c.mailbox.uidValidity}|${uid}`
        let source = this.lastSource?.key === key ? this.lastSource.source : undefined
        if (!source) {
          const m = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
          if (!m || !m.source) throw new Error('Message not found. It may have been moved.')
          source = m.source
        }
        const text = findCalendarPart((await simpleParser(source)).attachments)
        if (!text) throw new Error('This message has no calendar invitation.')
        return text
      },
      uidValidity
    )
  }

  /**
   * Answers an invitation the way calendars expect (iMIP): an email to the organiser carrying an iCalendar REPLY,
   * which Outlook, Google Calendar and iCloud apply to the event. The answer is kept with the saved message.
   */
  async answerInvite(accountId: string, path: string, uid: number, answer: InviteAnswer, uidValidity?: string): Promise<CalendarInvite> {
    if (!(answer in REPLY_WORDS)) throw new Error('Unknown answer.')
    const acc = this.store.getAccount(accountId)
    const text = await this.calendarText(accountId, path, uid, uidValidity)
    const invite = parseInvite(text, this.addressesOf(accountId))
    if (!invite || invite.method !== 'REQUEST') throw new Error("This message isn't an invitation you can answer.")
    const reply = buildReply(text, { name: acc.name, email: acc.email }, answer)
    const words = REPLY_WORDS[answer]
    await this.send(
      {
        accountId,
        to: reply.organizer,
        subject: `${words.subject}: ${reply.summary}`,
        text: `${acc.name || acc.email} has ${words.verb} this invitation.`
      },
      undefined,
      { method: 'REPLY', content: reply.ics }
    )

    const me = this.addressesOf(accountId)
    const answered: CalendarInvite = {
      ...invite,
      answer,
      attendees: invite.attendees.map((a) => (me.includes(a.email.toLowerCase()) ? { ...a, status: answer } : a))
    }
    const saved = this.cache.body(accountId, path, uid)
    if (saved) this.cache.saveBody(accountId, path, uid, { ...saved.detail, invite: answered }, saved.uidValidity)
    return answered
  }

  /** Writes the invitation to a temporary .ics file, for the default calendar app to open. */
  async inviteFile(accountId: string, path: string, uid: number, uidValidity?: string): Promise<string> {
    const text = await this.calendarText(accountId, path, uid, uidValidity)
    const summary = parseInvite(text, [])?.summary ?? 'invite'
    const dir = join(TEMP_ROOT, 'invites', randomUUID())
    await mkdir(dir, { recursive: true })
    const file = join(dir, `${summary.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80) || 'invite'}.ics`)
    await writeFile(file, text, 'utf8')
    return file
  }

  async setFlags(
    accountId: string,
    path: string,
    uids: number[],
    flags: { seen?: boolean; flagged?: boolean },
    uidValidity?: string
  ): Promise<void> {
    await this.withMailbox(
      accountId,
      path,
      async (c) => {
        const add: string[] = []
        const remove: string[] = []
        if (flags.seen !== undefined) (flags.seen ? add : remove).push('\\Seen')
        if (flags.flagged !== undefined) (flags.flagged ? add : remove).push('\\Flagged')
        const range = uids.join(',')
        // imapflow answers false, rather than throwing, when the server says no.
        if (add.length && !(await c.messageFlagsAdd(range, add, { uid: true }))) throw new Error(REFUSED_FLAGS)
        if (remove.length && !(await c.messageFlagsRemove(range, remove, { uid: true }))) throw new Error(REFUSED_FLAGS)
        this.cache.setFlags(accountId, path, uids, flags)
        this.statuses.delete(`${accountId}|${path}`)
      },
      uidValidity
    )
  }

  async markAllRead(accountId: string, path: string): Promise<number[]> {
    const rule = path === this.inboxOf(accountId) ? this.holdRule() : null
    return this.withMailbox(accountId, path, async (c) => {
      if (!c.mailbox || !c.mailbox.exists) return []
      // False can also mean nothing was unread; either way the next sync reads the flags again.
      this.statuses.delete(`${accountId}|${path}`)
      // Batched delivery: mail still held has not been shown, so it is not marked read unseen.
      const held = rule ? (await this.unreadSince(c, rule.deliveredUntil)).filter((r) => isHeld(r, rule)).map((r) => r.uid) : []
      if (held.length) {
        const unread = await c.search({ seen: false }, { uid: true })
        if (!Array.isArray(unread)) throw new Error('The server could not list unread messages. Try again.')
        const keep = new Set(held)
        const shown = unread.filter((u) => !keep.has(u))
        if (!shown.length) return []
        if (await c.messageFlagsAdd(packUids(shown), ['\\Seen'], { uid: true })) this.cache.setFlags(accountId, path, shown, { seen: true })
        else this.cache.clearCheckpoint(accountId, path)
        return shown
      }
      const unread = await c.search({ seen: false }, { uid: true })
      if (!Array.isArray(unread)) throw new Error('The server could not list unread messages. Try again.')
      if (unread.length && await c.messageFlagsAdd(packUids(unread), ['\\Seen'], { uid: true })) this.cache.setFlags(accountId, path, unread, { seen: true })
      else this.cache.clearCheckpoint(accountId, path)
      return unread
    })
  }

  // ---------- Labels ----------

  private isGmail(accountId: string): boolean {
    return this.store.getAccount(accountId).provider === 'gmail'
  }

  /** On Gmail, the label a folder stands for (a folder that is no system folder); undefined elsewhere. */
  private labelFolder(accountId: string, path: string): string | undefined {
    if (!this.isGmail(accountId) || path.toUpperCase() === 'INBOX' || GMAIL_SYSTEM_FOLDER.test(path)) return undefined
    const special = this.specialPaths.get(accountId)
    if (special && Object.values(special).includes(path)) return undefined
    return path
  }

  /** The account's folders, from the server or, offline, as saved on this PC. */
  private async folders(accountId: string): Promise<MailboxInfo[]> {
    const known = this.mailboxLists.get(accountId)
    if (known) return known
    try {
      return await this.listMailboxes(accountId)
    } catch (err) {
      const saved = this.cache.mailboxes(accountId)
      if (saved) return saved
      throw err
    }
  }

  private info(id: string, saved: AccountLabelStore, name?: string): LabelInfo {
    const style = saved.styles[id] ?? {}
    return { id, name: style.name || name || keywordName(id), colour: style.colour ?? defaultColour(id) }
  }

  async listLabels(accountId: string): Promise<AccountLabels> {
    const saved = this.store.accountLabels(accountId)
    const byName = (a: LabelInfo, b: LabelInfo) => a.name.localeCompare(b.name, 'en-GB', { sensitivity: 'base' })
    if (this.isGmail(accountId)) {
      const boxes = await this.folders(accountId)
      const labels = boxes
        .filter((b) => !b.specialUse && !GMAIL_SYSTEM_FOLDER.test(b.path) && b.path.toUpperCase() !== 'INBOX')
        .map((b) => this.info(b.path, saved, b.path))
      return { support: 'gmail', labels: labels.sort(byName) }
    }
    let support: LabelSupport | undefined = saved.support
    let seen = saved.seen ?? []
    try {
      await this.specialPath(accountId, 'inbox')
      const live = await this.withMailbox(accountId, this.inboxOf(accountId), async (c) => ({
        allowed: keywordsAllowed(c.mailbox),
        // FLAGS lists every keyword in use in the folder (and, on most servers, every one ever defined).
        flags: keywordLabels(c.mailbox ? c.mailbox.flags : undefined)
      }))
      support = live.allowed ? 'keywords' : 'none'
      seen = live.flags
      if (saved.support !== support || JSON.stringify(saved.seen ?? []) !== JSON.stringify(seen)) {
        this.store.setAccountLabels(accountId, { ...saved, support, seen })
      }
    } catch (err) {
      // Offline: what the server said last time.
      if (!support) throw err
    }
    if (support === 'none') return { support, labels: [] }
    const ids = new Set([...KEYWORD_DEFAULTS.map((d) => d.id), ...seen, ...Object.keys(saved.styles)])
    const labels = [...ids].filter((id) => !saved.styles[id]?.deleted && isLabelKeyword(id)).map((id) => this.info(id, saved))
    const order = (l: LabelInfo) => KEYWORD_DEFAULTS.findIndex((d) => d.id === l.id)
    // Thunderbird's five first, in its order; then the rest by name.
    return {
      support: 'keywords',
      labels: labels.sort((a, b) => {
        const x = order(a)
        const y = order(b)
        if (x >= 0 || y >= 0) return (x < 0 ? 99 : x) - (y < 0 ? 99 : y)
        return byName(a, b)
      })
    }
  }

  async setLabels(
    accountId: string,
    path: string,
    uids: number[],
    change: LabelChange,
    uidValidity?: string
  ): Promise<MoveResult | null> {
    const add = [...new Set(change.add ?? [])].filter(Boolean)
    const remove = [...new Set(change.remove ?? [])].filter((l) => l && !add.includes(l))
    if (!uids.length || (!add.length && !remove.length)) return null
    const gmail = this.isGmail(accountId)
    // Taking a Gmail label off in that label's own folder takes the messages out of it: note where they stay.
    const leaving = gmail && remove.includes(path) ? await this.specialPath(accountId, 'all') : undefined
    const ids = await this.withMailbox(
      accountId,
      path,
      async (c) => {
        const range = uids.join(',')
        if (gmail && !c.capabilities.has('X-GM-EXT-1')) throw new Error("This Gmail server didn't offer labels over IMAP.")
        if (!gmail && add.length && !keywordsAllowed(c.mailbox)) throw new Error(NO_KEYWORDS)
        let emailIds: string[] = []
        if (leaving) {
          const rows = await c.fetchAll(range, { uid: true, emailId: true }, { uid: true })
          emailIds = rows.map((r) => r.emailId).filter((id): id is string => !!id)
        }
        const opts = { uid: true, useLabels: gmail }
        // imapflow answers false, rather than throwing, when the server says no or drops a keyword it won't take.
        if (add.length && !(await c.messageFlagsAdd(range, add, opts))) throw new Error(gmail ? REFUSED_LABELS : NO_KEYWORDS)
        if (remove.length && !(await c.messageFlagsRemove(range, remove, opts))) throw new Error(REFUSED_LABELS)
        this.statuses.delete(`${accountId}|${path}`)
        if (leaving) this.cache.remove(accountId, path, uids, true)
        else this.cache.setLabels(accountId, path, uids, { add, remove })
        return emailIds
      },
      uidValidity
    )
    // The label folders gained or lost messages; their next visit must not be skipped as unchanged.
    if (gmail) for (const l of [...add, ...remove]) this.statuses.delete(`${accountId}|${l}`)
    if (!gmail) this.rememberKeywords(accountId, add)
    if (!leaving || !ids.length) return null
    return this.withMailbox(accountId, leaving, async (c) => {
      const found: number[] = []
      for (const emailId of ids) found.push(...((await c.search({ emailId }, { uid: true })) || []))
      this.statuses.delete(`${accountId}|${leaving}`)
      return found.length ? { path: leaving, uids: found, uidValidity: String(c.mailbox && c.mailbox.uidValidity) } : null
    })
  }

  /** Keywords used from WinMail stay offered even if the server's FLAGS list doesn't name them. */
  private rememberKeywords(accountId: string, ids: string[]): void {
    const saved = this.store.accountLabels(accountId)
    const fresh = ids.filter((id) => !saved.styles[id] || saved.styles[id]!.deleted)
    if (!fresh.length) return
    const styles = { ...saved.styles }
    for (const id of fresh) styles[id] = { ...styles[id], deleted: undefined }
    this.store.setAccountLabels(accountId, { ...saved, styles })
  }

  async createLabel(accountId: string, rawName: string, colour?: LabelColour): Promise<LabelInfo> {
    const name = rawName.trim().replace(/\s+/g, ' ')
    if (!name) throw new Error('Give the label a name.')
    const current = await this.listLabels(accountId)
    const same = current.labels.find((l) => l.name.localeCompare(name, 'en-GB', { sensitivity: 'base' }) === 0)
    if (same) return same
    const saved = this.store.accountLabels(accountId)
    if (current.support === 'gmail') {
      if (name.startsWith('\\') || GMAIL_SYSTEM_FOLDER.test(name)) throw new Error('Gmail keeps that name for itself.')
      const c = await this.client(accountId)
      const made = await c.mailboxCreate(name)
      await this.listMailboxes(accountId)
      const id = made.path
      this.store.setAccountLabels(accountId, { ...saved, styles: { ...saved.styles, [id]: { colour: colour ?? defaultColour(id) } } })
      return this.info(id, this.store.accountLabels(accountId), id)
    }
    if (current.support === 'none') throw new Error(NO_KEYWORDS)
    const id = keywordFor(name)
    if (!id) throw new Error('Use some letters or numbers in the name.')
    const taken = current.labels.find((l) => l.id === id)
    if (taken) return taken
    this.store.setAccountLabels(accountId, {
      ...saved,
      styles: { ...saved.styles, [id]: { name, colour: colour ?? defaultColour(id) } }
    })
    return this.info(id, this.store.accountLabels(accountId))
  }

  async updateLabel(accountId: string, id: string, patch: { name?: string; colour?: LabelColour }): Promise<LabelInfo> {
    let saved = this.store.accountLabels(accountId)
    const name = patch.name?.trim().replace(/\s+/g, ' ')
    let target = id
    if (name !== undefined && !name) throw new Error('Give the label a name.')
    if (name && this.isGmail(accountId) && name !== id) {
      if (name.startsWith('\\') || GMAIL_SYSTEM_FOLDER.test(name)) throw new Error('Gmail keeps that name for itself.')
      const c = await this.client(accountId)
      const res = await c.mailboxRename(id, name)
      target = res.newPath
      this.cache.relabelAll(accountId, id, target)
      this.cache.wipeFolder(accountId, id)
      await this.listMailboxes(accountId)
      const { [id]: style, ...rest } = saved.styles
      saved = { ...saved, styles: { ...rest, [target]: { ...style } } }
    }
    const style = { ...saved.styles[target] }
    if (name && !this.isGmail(accountId)) style.name = name
    if (patch.colour) style.colour = patch.colour
    delete style.deleted
    this.store.setAccountLabels(accountId, { ...saved, styles: { ...saved.styles, [target]: style } })
    return this.info(target, this.store.accountLabels(accountId), this.isGmail(accountId) ? target : undefined)
  }

  async deleteLabel(accountId: string, id: string): Promise<void> {
    const saved = this.store.accountLabels(accountId)
    if (this.isGmail(accountId)) {
      // Deleting a Gmail label takes it off every message; the messages stay in All Mail.
      const c = await this.client(accountId)
      await c.mailboxDelete(id)
      this.cache.relabelAll(accountId, id, null)
      this.cache.wipeFolder(accountId, id)
      const { [id]: _gone, ...styles } = saved.styles
      this.store.setAccountLabels(accountId, { ...saved, styles })
      await this.listMailboxes(accountId)
      return
    }
    // Keywords live on each message: take this one off everywhere it is.
    for (const b of await this.folders(accountId)) {
      await this.withMailbox(accountId, b.path, async (c) => {
        if (!c.mailbox || !c.mailbox.exists) return
        const uids = (await c.search({ keyword: id }, { uid: true })) || []
        if (!uids.length) return
        if (!(await c.messageFlagsRemove(packUids(uids), [id], { uid: true }))) throw new Error(REFUSED_LABELS)
        this.statuses.delete(`${accountId}|${b.path}`)
      })
    }
    this.cache.relabelAll(accountId, id, null)
    this.store.setAccountLabels(accountId, {
      ...saved,
      seen: (saved.seen ?? []).filter((k) => k !== id),
      styles: { ...saved.styles, [id]: { deleted: true } }
    })
  }

  async move(
    accountId: string,
    path: string,
    uids: number[],
    target: MoveTarget,
    uidValidity?: string
  ): Promise<MoveResult | null> {
    let dest = target === 'inbox' ? this.inboxOf(accountId) : await this.specialPath(accountId, target)
    // Gmail has no Archive folder; archiving there means "All Mail".
    if (!dest && target === 'archive') dest = await this.specialPath(accountId, 'all')
    if (!dest) throw new Error(`This account has no ${SPECIAL_NAME[target].toLowerCase()} mailbox.`)

    if (dest === path) {
      if (target === 'trash') {
        await this.withMailbox(
          accountId,
          path,
          async (c) => {
            if (!(await c.messageDelete(uids.join(','), { uid: true }))) throw new Error('The server refused to delete the message.')
            this.cache.remove(accountId, path, uids)
            this.statuses.delete(`${accountId}|${path}`)
          },
          uidValidity
        )
      }
      return null
    }
    return this.moveTo(accountId, path, uids, dest, uidValidity)
  }

  async moveTo(accountId: string, path: string, uids: number[], dest: string, uidValidity?: string): Promise<MoveResult | null> {
    if (dest === path) return null
    return this.withMailbox(
      accountId,
      path,
      async (c) => {
        const res = await c.messageMove(uids.join(','), dest, { uid: true })
        if (!res) throw new Error('The server refused to move the message.')
        const moved = uids.map((u) => res.uidMap?.get(u)).filter((u): u is number => u !== undefined)
        const destValidity = res.uidValidity === undefined ? undefined : String(res.uidValidity)
        this.cache.moved(accountId, path, uids, res.destination, res.uidMap, destValidity)
        this.statuses.delete(`${accountId}|${path}`)
        this.statuses.delete(`${accountId}|${res.destination}`)
        return moved.length === uids.length ? { path: res.destination, uids: moved, uidValidity: destValidity } : null
      },
      uidValidity
    )
  }

  /** Finds one message by its stable RFC Message-ID in the Inbox and Newsletters folder, then moves it. */
  async moveMessageById(accountId: string, messageId: string, dest: string): Promise<MoveResult | null> {
    const candidates = [this.inboxOf(accountId), await this.specialPath(accountId, 'newsletters')].filter((x): x is string => !!x)
    for (const path of candidates) {
      const uids = await this.withMailbox(accountId, path, async (c) => c.search({ header: { 'message-id': messageId } }, { uid: true }))
      if (Array.isArray(uids) && uids.length) return this.moveTo(accountId, path, uids, dest)
    }
    return null
  }

  // ---------- Waiting for ----------

  /**
   * Looks on the server for replies to messages sent with these Message-IDs. Whatever is found is fetched, which
   * passes it through the reply watch like any other mail. Throws when the account can't be searched, so the
   * caller knows nothing was learned. Gmail: the conversation in All Mail. Elsewhere: In-Reply-To and References
   * in the inbox, the archive and All Mail where there is one.
   */
  async lookForReplies(accountId: string, ids: string[]): Promise<void> {
    if (!ids.length) return
    if (this.isGmail(accountId)) {
      const all = await this.specialPath(accountId, 'all')
      if (!all) throw new Error('This Gmail account shows no All Mail folder over IMAP.')
      await this.withMailbox(accountId, all, async (c) => {
        if (!c.mailbox || !c.mailbox.exists) return
        for (const id of ids) {
          const own = await c.search({ header: { 'message-id': id } }, { uid: true })
          if (!Array.isArray(own)) throw new Error('The server refused the search.')
          if (!own.length) continue
          const rows = await c.fetchAll(own.join(','), { uid: true, threadId: true }, { uid: true })
          for (const threadId of new Set(rows.map((r) => r.threadId).filter((t): t is string => !!t))) {
            const uids = await c.search({ threadId }, { uid: true })
            if (!Array.isArray(uids)) throw new Error('The server refused the search.')
            const rest = uids.filter((u) => !own.includes(u)).sort((a, b) => b - a).slice(0, MAX_REPLY_ROWS)
            if (rest.length) await this.fetchSummaries(c, accountId, all, rest.join(','), true)
          }
        }
      })
      return
    }
    await this.specialPath(accountId, 'inbox')
    const paths = [this.inboxOf(accountId), await this.specialPath(accountId, 'archive'), await this.specialPath(accountId, 'all')]
    for (const path of new Set(paths.filter((p): p is string => !!p))) {
      await this.withMailbox(accountId, path, async (c) => {
        if (!c.mailbox || !c.mailbox.exists) return
        for (let i = 0; i < ids.length; i += REPLY_SEARCH_BATCH) {
          const batch = ids.slice(i, i + REPLY_SEARCH_BATCH)
          const criteria = batch.flatMap((id): SearchObject[] => [{ header: { 'in-reply-to': id } }, { header: { references: id } }])
          const uids = await c.search({ or: criteria }, { uid: true })
          if (!Array.isArray(uids)) throw new Error('The server refused the search.')
          const newest = uids.sort((a, b) => b - a).slice(0, MAX_REPLY_ROWS)
          if (newest.length) await this.fetchSummaries(c, accountId, path, newest.join(','), true)
        }
      })
    }
  }

  /** The sent copy of a message, found by Message-ID in Sent (or All Mail on Gmail); null when it isn't there. */
  async findSent(accountId: string, messageId: string): Promise<MessageSummary | null> {
    const paths = [await this.specialPath(accountId, 'sent'), this.isGmail(accountId) ? await this.specialPath(accountId, 'all') : undefined]
    for (const path of new Set(paths.filter((p): p is string => !!p))) {
      const found = await this.withMailbox(accountId, path, async (c) => {
        if (!c.mailbox || !c.mailbox.exists) return null
        const uids = (await c.search({ header: { 'message-id': messageId } }, { uid: true })) || []
        if (!uids.length) return null
        const rows = await this.fetchSummaries(c, accountId, path, String(Math.max(...uids)), true)
        return rows[0] ?? null
      })
      if (found) return found
    }
    return null
  }

  // ---------- Snooze ----------

  async snooze(accountId: string, path: string, uids: number[], until: string, uidValidity?: string): Promise<void> {
    let folder = await this.specialPath(accountId, 'snoozed')
    if (!folder) {
      const c = await this.client(accountId)
      folder = (await c.mailboxCreate(SNOOZE_FOLDER)).path
      await this.listMailboxes(accountId)
    }
    const ids = await this.withMailbox(
      accountId,
      path,
      async (c) => {
        const rows = await c.fetchAll(uids.join(','), { uid: true, envelope: true }, { uid: true })
        return rows.map((r) => r.envelope?.messageId).filter((id): id is string => !!id)
      },
      uidValidity
    )
    if (ids.length < uids.length) throw new Error('Messages without a Message-ID cannot be snoozed.')
    await this.moveTo(accountId, path, uids, folder, uidValidity)
    // One record per message: an older one left behind would wake it at the wrong time.
    this.store.setSnoozed([
      ...this.store.listSnoozed().filter((s) => s.accountId !== accountId || !ids.includes(s.messageId)),
      ...ids.map((messageId) => ({ accountId, messageId, mailbox: path, until }))
    ])
  }

  listSnoozed(): SnoozedInfo[] {
    return this.store.listSnoozed().map(({ accountId, messageId, until }) => ({ accountId, messageId, until }))
  }

  /**
   * New wake time for messages already in the Snoozed folder; null drops their records, for ones taken out of it.
   * A message put there some other way gets a record, waking to the Inbox.
   */
  setSnoozeTime(accountId: string, messageIds: string[], until: string | null): void {
    const all = this.store.listSnoozed()
    const mine = (s: Snoozed) => s.accountId === accountId && messageIds.includes(s.messageId)
    const mailboxOf = new Map(all.filter(mine).map((s) => [s.messageId, s.mailbox]))
    const added = until === null ? [] : messageIds.map((messageId) => ({ accountId, messageId, mailbox: mailboxOf.get(messageId), until }))
    this.store.setSnoozed([...all.filter((s) => !mine(s)), ...added])
  }

  /** Deletes everything in the Bin or Junk for good. Any other folder is refused. */
  async emptyFolder(accountId: string, path: string): Promise<number> {
    const use = (await this.folders(accountId)).find((b) => b.path === path)?.specialUse
    if (use !== 'trash' && use !== 'junk') throw new Error('Only the Bin and Junk can be emptied.')
    const n = await this.withMailbox(accountId, path, async (c) => {
      if (!c.mailbox || !c.mailbox.exists) return 0
      // By UID, so mail that arrives while this runs is left alone.
      const uids = await c.search({ all: true }, { uid: true })
      if (!Array.isArray(uids)) throw new Error('The server refused the search.')
      if (!uids.length) return 0
      if (!(await c.messageDelete(packUids(uids), { uid: true }))) throw new Error('The server refused to delete the messages.')
      return uids.length
    })
    this.cache.wipeFolder(accountId, path)
    this.statuses.delete(`${accountId}|${path}`)
    return n
  }

  /** Restores selected messages from the Snoozed folder and removes their wake records. */
  async unsnooze(accountId: string, messageIds: string[]): Promise<MoveResult[]> {
    const records = this.store.listSnoozed().filter((s) => s.accountId === accountId && messageIds.includes(s.messageId))
    if (!records.length) return []
    const folder = await this.specialPath(accountId, 'snoozed')
    if (!folder) return []
    const restored = new Set<Snoozed>()
    const results: MoveResult[] = []
    for (const mailbox of new Set(records.map((s) => s.mailbox || this.inboxOf(accountId)))) {
      const mine = records.filter((s) => (s.mailbox || this.inboxOf(accountId)) === mailbox)
      for (const s of mine) {
        const uids = await this.withMailbox(accountId, folder, async (c) => c.search({ header: { 'message-id': s.messageId } }, { uid: true }))
        const result = Array.isArray(uids) && uids.length ? await this.moveTo(accountId, folder, uids, mailbox) : null
        if (result) { results.push(result); restored.add(s) }
      }
      this.emit({ accountId, path: mailbox })
    }
    if (restored.size) this.store.setSnoozed(this.store.listSnoozed().filter((s) => !restored.has(s)))
    return results
  }

  /** Moves snoozed mail that is due back to the inbox, unread. */
  async wakeSnoozed(now = Date.now()): Promise<void> {
    const due = this.store.listSnoozed().filter((s) => Date.parse(s.until) <= now)
    if (!due.length) return
    const done = new Set<Snoozed>()
    const enabled = new Set(this.store.listAccounts().filter((a) => a.enabled).map((a) => a.id))
    for (const accountId of new Set(due.map((s) => s.accountId))) {
      const mine = due.filter((s) => s.accountId === accountId)
      if (!enabled.has(accountId)) continue
      try {
        const folder = await this.specialPath(accountId, 'snoozed')
        if (!folder) {
          mine.forEach((s) => done.add(s))
          continue
        }
        const inbox = this.inboxOf(accountId)
        await this.withMailbox(accountId, folder, async (c) => {
          for (const s of mine) {
            const uids = (await c.search({ header: { 'message-id': s.messageId } }, { uid: true })) || []
            if (uids.length) {
              await c.messageFlagsRemove(uids.join(','), ['\\Seen'], { uid: true })
              if (await c.messageMove(uids.join(','), inbox, { uid: true })) {
                this.cache.remove(accountId, folder, uids)
                this.statuses.delete(`${accountId}|${folder}`)
              }
            }
            done.add(s)
          }
        })
        this.emit({ accountId, path: inbox })
        this.emit({ accountId, path: folder })
      } catch (err) {
        console.error('[imap] could not wake snoozed mail:', err instanceof Error ? err.message : err)
      }
    }
    if (done.size) this.store.setSnoozed(this.store.listSnoozed().filter((s) => !done.has(s)))
  }

  // ---------- Newsletter magazine ----------

  /** The account's Inbox path. */
  inboxPath(accountId: string): string {
    return this.inboxOf(accountId)
  }

  /** The account's Newsletters folder; made on the server (a label on Gmail) when `create` and it is missing. */
  async newsletterPath(accountId: string, create: boolean): Promise<string | undefined> {
    const found = await this.specialPath(accountId, 'newsletters')
    if (found || !create) return found
    const c = await this.client(accountId)
    const made = (await c.mailboxCreate(NEWSLETTER_FOLDER)).path
    await this.listMailboxes(accountId)
    return (await this.specialPath(accountId, 'newsletters')) ?? made
  }

  /**
   * Inbox messages after `mark`, oldest first, at most `max`, with what Newsletter magazine decides by. Without a
   * mark, or after the server renumbered the Inbox, nothing is looked at: the mark starts at the newest message.
   */
  async inboxAfter(
    accountId: string,
    mark: { uidValidity: string; uid: number } | null,
    max = 500
  ): Promise<{ uidValidity: string; uid: number; items: NewsletterCandidate[] }> {
    return this.withMailbox(accountId, this.inboxOf(accountId), async (c) => {
      const mb = c.mailbox
      if (!mb) throw new Error('The Inbox could not be opened.')
      const validity = String(mb.uidValidity)
      if (!mark || mark.uidValidity !== validity) return { uidValidity: validity, uid: Math.max(0, Number(mb.uidNext) - 1), items: [] }
      if (!mb.exists) return { uidValidity: validity, uid: mark.uid, items: [] }
      const found = ((await c.search({ uid: `${mark.uid + 1}:*` }, { uid: true })) || [])
        .filter((u) => u > mark.uid)
        .sort((a, b) => a - b)
        .slice(0, max)
      if (!found.length) return { uidValidity: validity, uid: mark.uid, items: [] }
      return { uidValidity: validity, uid: found[found.length - 1]!, items: await this.candidates(c, found) }
    })
  }

  /** The newest `n` Inbox messages with what Newsletter magazine decides by. */
  async inboxNewest(accountId: string, n: number): Promise<{ uidValidity: string; items: NewsletterCandidate[] }> {
    return this.withMailbox(accountId, this.inboxOf(accountId), async (c) => {
      const mb = c.mailbox
      if (!mb) throw new Error('The Inbox could not be opened.')
      const validity = String(mb.uidValidity)
      if (!mb.exists) return { uidValidity: validity, items: [] }
      const all = ((await c.search({ all: true }, { uid: true })) || []).sort((a, b) => b - a).slice(0, n)
      return { uidValidity: validity, items: await this.candidates(c, all) }
    })
  }

  private async candidates(c: ImapFlow, uids: number[]): Promise<NewsletterCandidate[]> {
    const out: NewsletterCandidate[] = []
    for (let i = 0; i < uids.length; i += 200) {
      const rows = await c.fetchAll(
        uids.slice(i, i + 200).join(','),
        { uid: true, envelope: true, internalDate: true, headers: SUMMARY_HEADERS },
        { uid: true }
      )
      for (const r of rows) {
        const hdr = r.headers?.toString() ?? ''
        const from = toAddresses(r.envelope?.from)[0] ?? { name: '', email: '' }
        out.push({
          uid: r.uid,
          from,
          newsletter: newsletterFrom(hdr, from.email, r.envelope?.subject || '', isReplyHeaders(hdr, r.envelope?.inReplyTo)),
          messageId: r.envelope?.messageId || undefined,
          arrivedAt: r.internalDate ? new Date(r.internalDate).toISOString() : undefined
        })
      }
    }
    return out
  }

  /** Moves messages to Newsletters, making the folder if needed, a few hundred at a time. Returns how many moved. */
  async moveToNewsletters(accountId: string, path: string, uids: number[], uidValidity?: string): Promise<number> {
    if (!uids.length) return 0
    const dest = await this.newsletterPath(accountId, true)
    if (!dest) throw new Error('The Newsletters folder could not be made.')
    let moved = 0
    try {
      for (let i = 0; i < uids.length; i += 300) {
        const part = uids.slice(i, i + 300)
        await this.moveTo(accountId, path, part, dest, uidValidity)
        moved += part.length
      }
    } finally {
      if (moved) {
        this.emit({ accountId, path })
        this.emit({ accountId, path: dest })
      }
    }
    return moved
  }

  /** Moves a message back to the Inbox (Not a Newsletter). */
  async moveToInbox(accountId: string, path: string, uids: number[], uidValidity?: string): Promise<void> {
    const inbox = this.inboxOf(accountId)
    if (path === inbox) return
    await this.moveTo(accountId, path, uids, inbox, uidValidity)
    this.emit({ accountId, path })
    this.emit({ accountId, path: inbox })
  }

  // ---------- Unsubscribe audit ----------

  /**
   * Mail with a List-Unsubscribe header that arrived since `since`, from the Inbox, Newsletters and Archive (on Gmail,
   * All Mail, which holds them all). Headers and flags only; the newest 5,000 messages of each folder at most.
   */
  async listMail(accountId: string, since: Date): Promise<ListMessage[]> {
    const folders = this.isGmail(accountId)
      ? [await this.specialPath(accountId, 'all')]
      : [this.inboxOf(accountId), await this.specialPath(accountId, 'newsletters'), await this.specialPath(accountId, 'archive')]
    const out: ListMessage[] = []
    for (const path of [...new Set(folders.filter((p): p is string => !!p))]) {
      await this.withMailbox(accountId, path, async (c) => {
        const mb = c.mailbox
        if (!mb || !mb.exists) return
        const uids = ((await c.search({ since }, { uid: true })) || []).sort((a, b) => b - a).slice(0, AUDIT_MAX_PER_FOLDER)
        for (let i = 0; i < uids.length; i += 500) {
          const rows = await c.fetchAll(
            uids.slice(i, i + 500).join(','),
            { uid: true, envelope: true, flags: true, internalDate: true, headers: LIST_HEADERS },
            { uid: true }
          )
          for (const r of rows) {
            const hdr = r.headers?.toString() ?? ''
            const unsubscribeHeader = headerValue(hdr, 'list-unsubscribe')
            if (!unsubscribeHeader) continue
            const date = r.internalDate ?? r.envelope?.date
            out.push({
              accountId,
              mailbox: path,
              uid: r.uid,
              uidValidity: String(mb.uidValidity),
              from: toAddresses(r.envelope?.from)[0] ?? { name: '', email: '' },
              listId: listIdOf(headerValue(hdr, 'list-id')),
              date: (date ? new Date(date) : new Date()).toISOString(),
              seen: r.flags?.has('\\Seen') ?? false,
              messageId: r.envelope?.messageId || undefined,
              unsubscribe: parseListUnsubscribe(unsubscribeHeader, headerValue(hdr, 'list-unsubscribe-post'))
            })
          }
        }
      })
    }
    return out
  }

  // ---------- Contacts ----------

  /** Recipients of recent sent mail and senders of recent inbox mail, from envelopes only. */
  async collectAddresses(accountId: string, limit = 1000): Promise<{ sent: Address[]; received: Address[] }> {
    const scan = (path: string, pick: (e: MessageEnvelopeObject) => MessageAddressObject[] | undefined) =>
      this.withMailbox(accountId, path, async (c) => {
        const mb = c.mailbox
        if (!mb || !mb.exists) return []
        const rows = await c.fetchAll(`${Math.max(1, mb.exists - limit + 1)}:*`, { envelope: true })
        return rows.flatMap((r) =>
          (r.envelope ? (pick(r.envelope) ?? []) : [])
            .filter((a) => a.address)
            .map((a) => ({ name: a.name ?? '', email: a.address! }))
        )
      })

    const sentPath = await this.specialPath(accountId, 'sent')
    const sent = sentPath ? await scan(sentPath, (e) => [...(e.to ?? []), ...(e.cc ?? []), ...(e.bcc ?? [])]) : []
    const received = await scan(this.inboxOf(accountId), (e) => e.from)
    return { sent, received }
  }

  // ---------- Sending and drafts ----------

  /** One Message-ID and Date so the sent message and its saved copy match. */
  private mailOptions(acc: Account, input: SendInput, calendar?: Mail.IcalAttachment): Mail.Options {
    const inline = input.html ? inlineImages(input.html) : null
    return {
      from: { name: acc.name, address: acc.email },
      to: input.to || undefined,
      cc: input.cc || undefined,
      bcc: input.bcc || undefined,
      subject: input.subject,
      text: input.text,
      html: inline?.html || undefined,
      attachments: [
        ...(input.attachments ?? []).map((a) => ({ filename: a.filename, path: a.path })),
        ...(inline?.parts ?? [])
      ],
      inReplyTo: input.inReplyTo,
      references: input.references,
      icalEvent: calendar,
      // Marked as WinMail's, so the Brief can tell replies to the user from other mail at the same domain.
      messageId: `<${OWN_ID_PREFIX}${randomUUID()}@${acc.email.split('@')[1] ?? 'winmail'}>`,
      date: new Date(),
      // Attachments are local files only; never let a path fetch a URL.
      disableUrlAccess: true
    }
  }

  /**
   * `delivered` runs as soon as the server has accepted the message, before the Sent copy and draft clean-up.
   * `calendar` adds an iCalendar part, for answering invitations. Returns the message's Message-ID.
   */
  async send(input: SendInput, delivered?: () => void, calendar?: Mail.IcalAttachment): Promise<string> {
    const acc = this.store.getAccount(input.accountId)
    const creds = await this.creds(acc)
    const mail = this.mailOptions(acc, input, calendar)
    const raw = await compile(mail, false)
    const transport = smtpTransport(creds)
    try {
      await transport.sendMail({ ...mail, raw })
    } catch (err) {
      if (isAuthError(err)) this.tokens.forget(acc.id)
      throw new Error(friendlyError(err, acc.auth === 'oauth'))
    } finally {
      transport.close()
    }
    delivered?.()

    if (!getProvider(acc.provider).serverSavesSent) {
      const sent = await this.specialPath(acc.id, 'sent')
      if (sent) {
        try {
          const copy = input.bcc ? await compile(mail, true) : raw
          this.statuses.delete(`${acc.id}|${sent}`)
          await this.withUpload(acc.id, (c) => c.append(sent, copy, ['\\Seen']))
        } catch (err) {
          console.error('Could not save to Sent:', err)
        }
      }
    }
    if (input.draftUid) await this.removeDrafts(acc.id, [input.draftUid], true)
    return String(mail.messageId)
  }

  async saveDraft(input: SendInput): Promise<number | null> {
    const acc = this.store.getAccount(input.accountId)
    const drafts = await this.specialPath(acc.id, 'drafts')
    if (!drafts) {
      throw new Error(
        acc.provider === 'gmail'
          ? "Drafts can't be saved: turn on \"Show in IMAP\" for Drafts in Gmail's settings (Labels)."
          : "Drafts can't be saved: this account has no Drafts folder."
      )
    }
    const mail = this.mailOptions(acc, input)
    // The Waiting for switch goes with the draft, so reopening it elsewhere in WinMail keeps the user's choice.
    if (input.waitDays !== undefined) {
      mail.headers = { ...(mail.headers as Record<string, string> | undefined), [WAIT_HEADER]: String(Math.max(0, Math.round(input.waitDays))) }
    }
    const raw = await compile(mail, true)
    this.statuses.delete(`${acc.id}|${drafts}`)
    const uid = await this.withUpload(acc.id, async (c) => {
      const res = await c.append(drafts, raw, ['\\Draft', '\\Seen'])
      if (res && res.uid) {
        if (res.uidValidity) this.cache.rememberDraft(acc.id, res.uid, String(res.uidValidity))
        return res.uid
      }
      // Without UIDPLUS the server doesn't say; find the copy by the Message-ID it was just given.
      // The message is stored by now, so a failed lookup must not fail the save (a retry would add a copy).
      try {
        const lock = await c.getMailboxLock(drafts)
        try {
          const found = (await c.search({ header: { 'message-id': String(mail.messageId) } }, { uid: true })) || []
          return found.length ? Math.max(...found) : null
        } finally {
          lock.release()
        }
      } catch (err) {
        console.error('[imap] could not look up the saved draft:', err instanceof Error ? err.message : err)
        return null
      }
    })
    if (input.draftUid) await this.removeDrafts(acc.id, [input.draftUid], true)
    return uid
  }

  async deleteDraft(accountId: string, uid: number): Promise<void> {
    await this.removeDrafts(accountId, [uid], false)
  }

  /**
   * Deletes draft versions, plus any earlier ones that failed to go. On Gmail a plain expunge
   * only removes the Drafts label and the old version stays in All Mail, so drafts take a detour
   * through Trash and are deleted there. `quiet` keeps failures for the next try instead of throwing.
   */
  private async removeDrafts(accountId: string, uids: number[], quiet: boolean): Promise<void> {
    const acc = this.store.listAccounts().find((a) => a.id === accountId)
    if (!acc) {
      this.staleDrafts.delete(accountId)
      return
    }
    const all = [...new Set([...uids, ...(this.staleDrafts.get(accountId) ?? [])])]
    if (!acc.enabled) {
      // Never connect for a disabled account; try again once it is back.
      this.staleDrafts.set(accountId, new Set(all))
      return
    }
    try {
      const drafts = await this.specialPath(accountId, 'drafts')
      if (!drafts || !all.length) return
      const trash = acc.provider === 'gmail' ? await this.specialPath(accountId, 'trash') : undefined
      await this.withUpload(accountId, async (c) => {
        let inTrash: number[] = []
        const lock = await c.getMailboxLock(drafts)
        try {
          // A UID remembered from before the folder was renumbered now belongs to another message.
          const live = String(c.mailbox && c.mailbox.uidValidity)
          const ids = all.filter((u) => {
            const was = this.cache.draftValidity(accountId, u)
            return was === undefined || was === live
          })
          if (!ids.length) return
          if (trash) {
            const res = await c.messageMove(ids.join(','), trash, { uid: true })
            if (!res) throw new Error('The server refused to remove the old draft.')
            inTrash = ids.map((u) => res.uidMap?.get(u)).filter((u): u is number => u !== undefined)
          } else if (c.capabilities.has('UIDPLUS')) {
            if (!(await c.messageDelete(ids.join(','), { uid: true }))) {
              throw new Error('The server refused to remove the old draft.')
            }
          } else {
            // Plain EXPUNGE would also remove messages other apps flagged but kept; expunge only when all flagged are ours.
            await c.messageFlagsAdd(ids.join(','), ['\\Deleted'], { uid: true })
            const flagged = (await c.search({ deleted: true }, { uid: true })) || []
            if (flagged.every((u) => ids.includes(u))) await c.messageDelete(ids.join(','), { uid: true })
          }
        } finally {
          // One lock at a time per connection: Trash is locked only after Drafts is released.
          lock.release()
        }
        if (trash && inTrash.length) {
          const t = await c.getMailboxLock(trash)
          try {
            await c.messageDelete(inTrash.join(','), { uid: true })
          } finally {
            t.release()
          }
        }
      })
      this.cache.remove(accountId, drafts, all)
      this.statuses.delete(`${accountId}|${drafts}`)
      this.cache.forgetDrafts(accountId, all)
      this.staleDrafts.delete(accountId)
    } catch (err) {
      this.staleDrafts.set(accountId, new Set(all))
      if (!quiet) throw err
      console.error('[imap] could not remove old draft:', err instanceof Error ? err.message : err)
    }
  }

  /** A saved message as Compose input; attachments go to temporary files. */
  async openDraft(accountId: string, path: string, uid: number, uidValidity?: string): Promise<SendInput> {
    const { source, validity } = await this.withMailbox(
      accountId,
      path,
      async (c) => {
        const m = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
        if (!m || !m.source) throw new Error('Message not found. It may have been moved.')
        return { source: m.source, validity: String(c.mailbox && c.mailbox.uidValidity) }
      },
      uidValidity
    )
    const p = await simpleParser(source)
    const dir = join(TEMP_ROOT, randomUUID())
    const attachments: OutgoingAttachment[] = []
    for (const [i, a] of p.attachments.entries()) {
      if (a.related) continue
      const filename = basename(a.filename || 'attachment')
      const file = join(dir, String(i), filename)
      await mkdir(join(dir, String(i)), { recursive: true })
      await writeFile(file, a.content)
      attachments.push({ path: file, filename, size: a.size })
    }
    const refs = p.references ? (Array.isArray(p.references) ? p.references : [p.references]) : []
    const isDraft = path === (await this.specialPath(accountId, 'drafts'))
    if (isDraft) this.cache.rememberDraft(accountId, uid, validity)
    const waitHeader = String(p.headers.get(WAIT_HEADER.toLowerCase()) ?? '').trim()
    const wait = /^\d{1,3}$/.test(waitHeader) ? Number(waitHeader) : undefined
    return {
      accountId,
      to: formatAddresses(parsedAddresses(p.to)),
      cc: formatAddresses(parsedAddresses(p.cc)),
      bcc: formatAddresses(parsedAddresses(p.bcc)),
      subject: p.subject ?? '',
      text: p.text ?? '',
      html: p.html || undefined,
      attachments,
      inReplyTo: p.inReplyTo,
      references: refs,
      draftUid: isDraft ? uid : undefined,
      waitDays: wait
    }
  }
}
