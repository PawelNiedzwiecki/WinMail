import { getProvider } from '@shared/providers'
import type { Account } from '@shared/types'
import { chipLabel } from './addresses'
import type { ComposeAttachment, ComposeSession, Confirm } from './sessions'

const FIELD_NAME = { to: 'To', cc: 'Cc', bcc: 'Bcc' } as const
const MB = 1024 * 1024

export const extensionOf = (filename: string) => {
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : ''
}

/** Files the account's provider refuses to send. */
export function isBlocked(filename: string, account: Account | undefined): boolean {
  const blocked = account ? getProvider(account.provider).blockedExtensions : undefined
  return !!blocked?.includes(extensionOf(filename))
}

/** Reasons the message can't be sent as it is, shown in the card's error banner. */
export function blockingProblem(s: ComposeSession, account: Account): string | null {
  if (!s.to.length && !s.cc.length && !s.bcc.length) return 'Add at least one recipient.'
  for (const field of ['to', 'cc', 'bcc'] as const) {
    const bad = s[field].find((c) => !c.valid)
    if (bad) return `Check the address “${chipLabel(bad)}” in ${FIELD_NAME[field]}.`
  }
  const provider = getProvider(account.provider)
  const blocked = s.attachments.find((a) => isBlocked(a.filename, account))
  if (blocked) return `${provider.name} doesn't allow sending ${blocked.filename}. Remove it or put it in a cloud folder.`
  const size = attachmentSize(s.attachments, account)
  return size?.over ? size.text : null
}

/**
 * The running total under the attachment chips, "18.4 of 25 MB"; past the provider's limit it reads as the
 * problem Send would report. Null with nothing attached.
 */
export function attachmentSize(
  attachments: Pick<ComposeAttachment, 'size' | 'pending'>[],
  account: Account
): { text: string; over: boolean } | null {
  const files = attachments.filter((a) => !a.pending)
  if (!files.length) return null
  const provider = getProvider(account.provider)
  const total = files.reduce((sum, a) => sum + a.size, 0)
  const mb = (total / MB).toFixed(1)
  if (total > provider.maxAttachmentsMB * MB) {
    return { over: true, text: `Too large to send: ${mb} MB of attachments, ${provider.name} allows ${provider.maxAttachmentsMB} MB.` }
  }
  return { over: false, text: `${mb} of ${provider.maxAttachmentsMB} MB` }
}

/** "attached" and friends in a few languages, for the forgotten-attachment check. */
const MENTIONS_ATTACHMENT =
  /(^|[^\p{L}])(attach(ed|ment|ments|ing)?|enclosed|za[łl][aą]cz\p{L}*|anbei|anhang|pi[eè]ces? jointes?|ci-joint|adjunt[oa]s?)(?=$|[^\p{L}])/iu

/**
 * Questions asked before sending, in the order Gmail asks them; Send anyway skips one. With
 * `scheduleAt` (Schedule send), OK reads Schedule Anyway and carries the time, so it goes on scheduling.
 */
export function confirmations(s: ComposeSession, ownText: string, scheduleAt?: Date): Confirm[] {
  const out: Confirm[] = []
  const ok = scheduleAt ? 'Schedule Anyway' : 'Send Anyway'
  const when = scheduleAt ? { scheduleAt: scheduleAt.toISOString() } : {}
  const verb = scheduleAt ? 'Schedule' : 'Send'
  if (!s.subject.trim()) {
    // Replies come with "Re:", so this asks about new messages, or a reply whose subject was cleared.
    out.push(
      ownText.trim()
        ? { kind: 'send-no-subject', text: `${verb} this message without a subject?`, ok, ...when }
        : { kind: 'send-empty', text: `${verb} this message without a subject or text?`, ok, ...when }
    )
  }
  if (!s.attachments.length && MENTIONS_ATTACHMENT.test(ownText)) {
    out.push({
      kind: 'send-no-attachment',
      text: 'You mentioned an attachment, but nothing is attached.',
      ok,
      alt: { label: 'Attach Files…', kind: 'attach' },
      ...when
    })
  }
  return out
}

/** Questions in the order they are asked. */
const ORDER: Confirm['kind'][] = ['send-empty', 'send-no-subject', 'send-no-attachment']

/** Send Anyway on one question: it and the ones asked before it are answered. */
export function answeredThrough(kind: Confirm['kind']): Confirm['kind'][] {
  const i = ORDER.indexOf(kind)
  return i < 0 ? [kind] : ORDER.slice(0, i + 1)
}
