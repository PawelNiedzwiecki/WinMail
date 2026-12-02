import type { MarkReadMode } from './types'

/** How long a message stays on screen before "after a few seconds" marks it read. */
export const MARK_READ_DELAY_MS = 2000

/**
 * Milliseconds to wait before marking the message on screen read, or null when it is only marked read by hand.
 * Anything unknown (an older settings file) counts as "when shown".
 */
export function markReadDelay(mode: MarkReadMode | undefined): number | null {
  if (mode === 'manual') return null
  return mode === 'delay' ? MARK_READ_DELAY_MS : 0
}
