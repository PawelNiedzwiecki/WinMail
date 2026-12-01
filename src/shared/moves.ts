import type { MoveTarget, SpecialUse } from './types'

/**
 * True when moving a message out of a folder with special use `from` to `target` would leave it
 * where it is: Archive in Archive, Junk in Junk, Move to Inbox in the Inbox, and Archive in All Mail
 * on an account with no Archive folder (Gmail, where archiving means All Mail). Mirrors the folder
 * `MailService.move` picks. Delete in the Bin is not a no-op (it deletes forever), so it is never
 * counted here; see `deletesForever`.
 */
export function alreadyThere(target: MoveTarget, from: SpecialUse | null | undefined, hasArchive: boolean): boolean {
  if (!from || target === 'trash') return false
  if (target === 'archive') return from === 'archive' || (from === 'all' && !hasArchive)
  return from === target
}

/** Delete on a message already in the Bin removes it for good, with no Undo. */
export const deletesForever = (from: SpecialUse | null | undefined): boolean => from === 'trash'

/** Folders where the action bar leads with Move to Inbox (Junk has Not Junk instead). */
export const offersMoveToInbox = (from: SpecialUse | null | undefined): boolean =>
  from === 'archive' || from === 'all' || from === 'snoozed' || from === 'trash'
