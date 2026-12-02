import { markReadDelay } from '@shared/reading'
import type { MarkReadMode, MessageSummary } from '@shared/types'
import { groupThreads } from './threads'

/**
 * The selection to bring back when a folder seen before is shown again, or null. A message that is gone is not
 * selected, nor one whose showing would mark something read that is unread now (Settings > General > Mark as read):
 * going back to a folder should not read mail on its own.
 */
export function restorableSelection(
  key: string | null | undefined,
  messages: MessageSummary[],
  opts: { markRead: MarkReadMode; conversations: boolean }
): string | null {
  if (!key) return null
  const m = messages.find((x) => x.key === key)
  if (!m) return null
  if (markReadDelay(opts.markRead) === null) return key
  const shown = opts.conversations ? (groupThreads(messages).find((t) => t.members.some((x) => x.key === key))?.members ?? [m]) : [m]
  return shown.every((x) => x.seen) ? key : null
}
