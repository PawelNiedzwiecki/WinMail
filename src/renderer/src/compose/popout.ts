import type { MessageDetail, MessageSummary, QueuedSend, ScheduledInfo, Settings } from '@shared/types'
import type { QuoteSelection } from './selection'
import type { ComposeSession, ReplyMode } from './sessions'

/** This page is a pop-out compose window: one card, no mailbox. */
export const IS_POPOUT = location.hash === '#popout'
/** This page is a message window: one message, opened by double-clicking it in the list. */
export const IS_MESSAGE_WINDOW = location.hash === '#message'

/** What the main window hands a new pop-out window. */
export interface PopoutPayload {
  session: ComposeSession
  /** Edits the server's draft doesn't have yet, so the new window saves them. */
  unsaved: boolean
}

/**
 * What a pop-out tells the main window. It outlives the pop-out, which closes as soon as its card
 * is gone, so toasts with Undo and the sent-mail bookkeeping live in the main window.
 */
export type PopoutMessage =
  | { type: 'adopt'; session: ComposeSession; unsaved: boolean }
  /**
   * `archive`: Send & archive, so the main window archives the message answered. `session`: the card as
   * sent, so Undo can open it in a window again.
   */
  | { type: 'queued'; queued: QueuedSend; accountId: string; archive?: MessageSummary; session: ComposeSession }
  | { type: 'scheduled'; info: ScheduledInfo; at: string; reply: ComposeSession['reply'] }
  | { type: 'discarded'; session: ComposeSession }
  | { type: 'settings'; settings: Settings }
  /** From a message window: reply to, reply all or forward its message. */
  | {
      type: 'reply'
      mode: ReplyMode
      summary: MessageSummary
      detail: MessageDetail | null
      allowRemote: boolean
      /** Text selected in the message window, to quote only that. */
      selection?: QuoteSelection | null
    }
