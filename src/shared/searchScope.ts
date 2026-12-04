import type { MailboxInfo, SpecialUse } from './types'

/**
 * The folders "Search all mail" asks in one account: All Mail where there is one (Gmail), otherwise the
 * Inbox, Archive and Sent. `current`, the folder being searched before, stays in, so widening a search
 * never loses a result (All Mail leaves out Junk and the Bin).
 */
export function allMailFolders(boxes: MailboxInfo[] | undefined, current?: string): string[] {
  const of = (use: SpecialUse) => boxes?.find((b) => b.specialUse === use)?.path
  const all = of('all')
  const wide = all ? [all] : [of('inbox') ?? 'INBOX', of('archive'), of('sent')]
  const currentUse = boxes?.find((b) => b.path === current)?.specialUse
  // Everything but Junk and the Bin is already in All Mail.
  const covered = !!all && currentUse !== 'junk' && currentUse !== 'trash'
  return [...new Set([...wide, covered ? undefined : current].filter((p): p is string => !!p))]
}
