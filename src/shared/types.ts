import { NO_OPT_INS, type ContentFeatureId, type ContentOptIns } from './contentFeatures'
import type { GoogleClientInfo } from './googleClient'

export type Security = 'tls' | 'starttls' | 'none'

export interface ServerConfig {
  host: string
  port: number
  security: Security
}

export type ProviderId = 'icloud' | 'gmail' | 'yahoo' | 'fastmail' | 'outlook' | 'other'

/** How the account logs in to IMAP and SMTP. Accounts saved before OAuth have none: password. */
export type AuthMethod = 'password' | 'oauth'

export interface Account {
  id: string
  provider: ProviderId
  /** Label shown in the sidebar, e.g. "iCloud" or "Work". */
  description: string
  /** Full name used in the From header. */
  name: string
  email: string
  username: string
  auth?: AuthMethod
  /** OAuth accounts: the Google client that issued the refresh token. Missing on older accounts: the built-in one. */
  oauthClientId?: string
  enabled: boolean
  /** Plain text added below new messages and above quoted text in replies. */
  signature?: string
  imap: ServerConfig
  smtp: ServerConfig
}

/** What adding a Google account did: a new account, or an existing one signed in again. */
export interface AddGoogleResult {
  account: Account
  renewed: boolean
}

export type AccountInput = Omit<Account, 'id'> & { password: string }

export interface AccountUpdate {
  account: Account
  /** Only set when the password changed. */
  password?: string
}

export type SpecialUse =
  | 'inbox'
  | 'drafts'
  | 'sent'
  | 'junk'
  | 'trash'
  | 'archive'
  | 'all'
  | 'flagged'
  /** WinMail's own folder for snoozed mail. */
  | 'snoozed'
  /** Where Newsletter magazine moves Newsletters (a label on Gmail). */
  | 'newsletters'

export interface MailboxInfo {
  path: string
  name: string
  specialUse: SpecialUse | null
  /** Unread messages; in an Inbox, held mail (Batched delivery) is not counted. */
  unseen: number
  depth: number
  /** Inbox only, while Batched delivery is on: unread messages held until the next Delivery. */
  held?: number
}

export interface Address {
  name: string
  email: string
}

/** Someone you've written to or heard from, for recipient autocomplete. */
export interface Contact {
  name: string
  email: string
  /** One of the user's own addresses, offered last in suggestions. */
  own?: boolean
}

export interface ContactsStatus {
  /** e.g. "Google Contacts"; null when the provider has no address book WinMail can read. */
  source: string | null
  /** Contacts from the address book. */
  saved: number
  /** People found in the account's mail. */
  fromMail: number
  /** Why the address book could not be read, if it couldn't. */
  error: string | null
  loading: boolean
}

export interface MessageSummary {
  /** accountId|mailbox|uid */
  key: string
  accountId: string
  mailbox: string
  uid: number
  from: Address
  to: Address[]
  subject: string
  preview: string
  date: string
  /**
   * When the server received it (IMAP INTERNALDATE), which Batched delivery holds by. Missing on rows saved before
   * WinMail read it; `date` stands in.
   */
  arrivedAt?: string
  seen: boolean
  flagged: boolean
  hasAttachments: boolean
  /** Message-ID header, for grouping conversations. */
  messageId?: string | null
  /** Message-IDs this one replies to (In-Reply-To and References). */
  parents?: string[]
  /** Gmail's X-GM-THRID; groups conversations exactly on Google accounts. */
  threadId?: string
  /** Inbox category worked out by WinMail from sender and headers (see shared/categorize.ts). */
  category?: GmailCategory
  /**
   * The folder's UIDVALIDITY when this was listed. Sent back with anything that acts on `uid`, so a message list
   * saved before the server renumbered the folder cannot act on a different message.
   */
  uidValidity?: string
  /**
   * Label ids on the message (see `LabelInfo`): Gmail user labels on Google accounts, IMAP keywords elsewhere.
   * Missing on rows saved before WinMail read labels; they arrive with the folder's next full flag read.
   */
  labels?: string[]
  /**
   * Its headers look like a Newsletter (List-Unsubscribe, not a discussion list, reply, receipt or social
   * notification). Sender rules, VIPs and own mail are applied on top (shared/newsletters.ts `isNewsletter`).
   */
  newsletter?: boolean
}

/** A sender the user decided about: always or never a Newsletter. */
export interface NewsletterRuleEntry {
  /** Lower case. */
  email: string
  name?: string
  rule: 'always' | 'never'
}

/** A message to act on, as the window knows it. */
export interface MessageRef {
  accountId: string
  mailbox: string
  uid: number
  uidValidity?: string
  messageId?: string | null
}

/** Inbox category tabs: Gmail's own on Google accounts, worked out by WinMail elsewhere. */
export type GmailCategory = 'primary' | 'social' | 'promotions' | 'updates' | 'forums'

export interface AttachmentInfo {
  index: number
  filename: string
  contentType: string
  size: number
}

export interface MessageDetail extends MessageSummary {
  cc: Address[]
  /** Only present on your own drafts and sent mail. */
  bcc: Address[]
  /** Reply-To header; replies go here instead of From when set. */
  replyTo: Address[]
  html: string | null
  text: string
  messageId: string | null
  references: string[]
  attachments: AttachmentInfo[]
  /** From List-Unsubscribe; null when the sender offers no way out. */
  unsubscribe: Unsubscribe | null
  /** A calendar invitation in the message, or null. Missing on messages saved before WinMail looked for them. */
  invite?: CalendarInvite | null
}

/** An RSVP answer, as the iCalendar PARTSTAT value. */
export type InviteAnswer = 'ACCEPTED' | 'TENTATIVE' | 'DECLINED'

export interface InviteAttendee extends Address {
  /** iCalendar PARTSTAT: NEEDS-ACTION, ACCEPTED, TENTATIVE, DECLINED, DELEGATED. */
  status: string
}

/** An event sent by mail (iCalendar). */
export interface CalendarInvite {
  /** REQUEST: an invitation or update; CANCEL: called off; REPLY: a guest answered; PUBLISH: for information. */
  method: string
  uid: string
  summary: string
  /** An instant (ISO) for timed events; a date ("2026-10-27") for all-day ones, whose `end` is the day after. */
  start: string
  end: string | null
  allDay: boolean
  recurring: boolean
  location: string | null
  /** Video conference link from the event URL, conference property, or description. */
  conferenceUrl: string | null
  organizer: Address | null
  attendees: InviteAttendee[]
  /** Your answer: as the invitation has it, or the last one sent from WinMail. */
  answer: InviteAnswer | null
  /** You organised it: nothing to answer. */
  isOrganizer: boolean
}

export interface Unsubscribe {
  /** https link; with `oneClick` it is POSTed to directly (RFC 8058). */
  url?: string
  mailto?: string
  oneClick: boolean
}

/** How a mailing list can be left: in the background (one-click POST or an email), or only on its web page. */
export type UnsubscribeWay = 'one-click' | 'email' | 'web'

/** One message with a List-Unsubscribe header, as the Unsubscribe audit reads it (headers and flags only). */
export interface ListMessage {
  accountId: string
  mailbox: string
  uid: number
  uidValidity?: string
  from: Address
  /** List-Id's identifier (the part in angle brackets, lower case), if any. */
  listId?: string
  /** ISO. */
  date: string
  seen: boolean
  messageId?: string
  unsubscribe: Unsubscribe | null
}

/** A mailing list in the Unsubscribe audit. */
export interface MailingList {
  /** List-Id, else the sender's address, lower case. */
  key: string
  name: string
  address: string
  total: number
  opened: number
  /** ISO time of the newest message. */
  lastAt: string
  /** Accounts that get it. */
  accountIds: string[]
  /** The newest way out offered, and the account it came to (the one an unsubscribe email is sent from). */
  unsubscribe: Unsubscribe | null
  way: UnsubscribeWay | null
  accountId: string
  /** When WinMail unsubscribed from it, if it did. */
  unsubscribedAt?: string
  /** Unsubscribed, yet mail came more than 7 days after. */
  stillSending?: boolean
}

export interface AuditResult {
  lists: MailingList[]
  /** How far back it looked, in days. */
  days: number
  /** Accounts that could not be looked through, with the reason. */
  errors: { accountId: string; error: string }[]
}

export interface UnsubscribeResult {
  key: string
  ok: boolean
  /** One-click and email unsubscribes are done; a web-page one only says to open it. */
  way: UnsubscribeWay | null
  error?: string
  /** Messages moved to the Bin, when asked. */
  moved?: number
}

/** Colours a label can have; drawn from a palette that works in light and dark. */
export type LabelColour = 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'grey'

export const LABEL_COLOURS: LabelColour[] = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'grey']

/**
 * How an account keeps labels: Gmail labels (X-GM-LABELS), IMAP keywords (custom flags, `$label1`…`$label5` as
 * Thunderbird uses them), or not at all when the server does not let mail apps store keywords.
 */
export type LabelSupport = 'gmail' | 'keywords' | 'none'

export interface LabelInfo {
  /** Gmail: the label's name as IMAP has it (also its folder path). Keywords: the keyword, e.g. `$label1`. */
  id: string
  /** What the user sees; for keywords this can be renamed in WinMail without touching the server. */
  name: string
  /** Kept on this PC: Gmail does not share label colours over IMAP. */
  colour: LabelColour
}

export interface AccountLabels {
  support: LabelSupport
  labels: LabelInfo[]
}

/** Labels to add to and take off messages. */
export interface LabelChange {
  add?: string[]
  remove?: string[]
}

export type MoveTarget = 'trash' | 'archive' | 'junk' | 'inbox'

/** Where moved messages ended up, so the move can be undone. */
export interface MoveResult {
  path: string
  uids: number[]
  /** UIDVALIDITY of the destination, for undoing the move. */
  uidValidity?: string
}

/** A file on disk to attach when sending. */
export interface OutgoingAttachment {
  path: string
  filename: string
  size: number
}

export interface SendInput {
  accountId: string
  to: string
  cc?: string
  bcc?: string
  subject: string
  /** Plain-text body, or the plain-text alternative of `html`. */
  text: string
  /** Rich-text body. */
  html?: string
  attachments?: OutgoingAttachment[]
  inReplyTo?: string
  references?: string[]
  /** UID of this message's copy in the Drafts folder, deleted once it is sent. */
  draftUid?: number
  /**
   * Waiting for a reply: comes back as a nudge after this many days without one. 0 means the user turned the
   * switch off; missing means Compose never decided (older drafts and other senders), which also means off.
   */
  waitDays?: number
}

/** A sent message WinMail is waiting for a reply to (Waiting for). Kept on this PC only. */
export interface WaitingInfo {
  id: string
  accountId: string
  /** The sent message's Message-ID; a reply carries it in In-Reply-To or References. */
  messageId: string
  /** Recipients as typed, for the list. */
  to: string
  subject: string
  /** ISO time it was sent. */
  sentAt: string
  days: number
  /** ISO time it comes back as a nudge unless someone replies first. */
  dueAt: string
  /** ISO time it came back: nobody replied in time. */
  nudgedAt?: string
}

/** Batched delivery as it stands now. */
export interface DeliveryState {
  on: boolean
  /** Delivery times, "HH:MM", in order. */
  times: string[]
  /** ISO time; Inbox mail that arrived after it is held. Null while batching is off. */
  deliveredUntil: string | null
  /** ISO time of the next Delivery; null while batching is off. */
  nextAt: string | null
  /** The last Delivery WinMail made, if any. */
  last: { at: string; kind: DeliveryKind; count: number } | null
}

/**
 * How a Delivery came about: a Delivery time passed while WinMail ran; WinMail started (or woke) after Delivery times
 * it missed; or the user pressed Deliver Now.
 */
export type DeliveryKind = 'scheduled' | 'catch-up' | 'now'

/** A held message that a Delivery showed. */
export interface DeliveredItem {
  accountId: string
  mailbox: string
  uid: number
  uidValidity?: string
  messageId?: string | null
  parents?: string[]
  from: Address
  to: Address[]
  subject: string
  preview: string
  /** ISO time the server received it. */
  arrivedAt: string
  category?: GmailCategory
  flagged: boolean
  hasAttachments: boolean
  /** It carries a calendar invitation (a text/calendar part or an .ics file). Missing on records saved before. */
  hasInvite?: boolean
  /** Sent to a list or in bulk (List-Id, List-Unsubscribe or Precedence: bulk/list/junk). */
  bulk?: boolean
  /** Auto-Submitted, X-Autoreply or X-Autorespond: an automatic answer, not a person writing. */
  automatic?: boolean
}

/** One Delivery: what it showed. Kept on this PC (the last 14) for the Brief. */
export interface DeliveryRecord {
  id: string
  /** ISO: the Delivery time for scheduled ones, when it happened for catch-up and Deliver Now. */
  at: string
  kind: DeliveryKind
  /** The first Delivery of its local day; its Brief is the Morning brief. */
  first: boolean
  /** Newest first, at most 200. */
  items: DeliveredItem[]
  /** How many more were delivered than `items` holds. */
  more: number
}

/** Opens the Waiting for list, e.g. from a nudge notification; `followUp` starts a follow-up to that message. */
export interface WaitingOpenEvent {
  id?: string
  followUp?: boolean
}

export interface ScheduledInfo {
  id: string
  accountId: string
  to: string
  subject: string
  /** ISO time. */
  sendAt: string
  /** Why the last attempt failed; it is retried on the next check. */
  error?: string
}

/** Why a message waits in the outbox: the undo-send delay, or Schedule send. */
export type OutboxKind = 'undo' | 'scheduled'

/** A message held for the undo-send delay. */
export interface QueuedSend {
  id: string
  /** ISO time it goes out unless taken back with `cancelScheduled`. */
  sendAt: string
}

export interface OutboxEvent {
  id: string
  kind: OutboxKind
  state: 'sent' | 'failed'
  error?: string
  /** The Message-ID a sent message went out with, to find its copy in Sent. */
  messageId?: string
}

/** An undo-send message that could not be sent, handed back once so Compose can reopen it. */
export interface FailedSend {
  id: string
  input: SendInput
  error: string
}

export interface Template {
  id: string
  name: string
  text: string
}

/** A message the user asked to open, e.g. by clicking a notification. */
export interface OpenMessageEvent {
  accountId: string
  path: string
  uid: number
}

/** A mailto: link clicked in a window, for the main window to open as a new message. */
export interface MailtoEvent {
  to: string
  cc: string
  bcc: string
  subject: string
  body: string
  /** The account whose message held the link, when the main process knows it (a message window). */
  accountId?: string
}

/** Claude tasks that send message content; each is a declared Content opt-in. */
export type AiTask = ContentFeatureId

export interface AiInput {
  task: AiTask
  from: string
  subject: string
  text: string
}

/** Where a `MailQuery` looks, by folder role; null in the query means the open mailbox. */
export type MailQueryFolder = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'all'

/**
 * A structured search: what Claude made of a question like "invoices from Northwind last month", and what the
 * chips under the search box edit. Empty lists and nulls match everything; everything set must match.
 */
export interface MailQuery {
  /** Sender names, addresses or domains; any of them. */
  from: string[]
  /** Recipient names, addresses or domains; any of them. */
  to: string[]
  /** Words or phrases that must all be in the subject. */
  subject: string[]
  /** Words or phrases that must all appear somewhere in the message. */
  words: string[]
  /** First day included, YYYY-MM-DD in the user's time zone. */
  after: string | null
  /** Last day included, YYYY-MM-DD. */
  before: string | null
  read: 'unread' | 'read' | null
  /** Only flagged (starred) messages. */
  flagged: boolean
  hasAttachment: boolean
  category: GmailCategory | null
  folder: MailQueryFolder | null
  /** Label ids that must all be on the message (Gmail `label:`, IMAP KEYWORD). */
  labels?: string[]
}

export type Appearance = 'system' | 'light' | 'dark'

/** How message bodies are drawn; 'app' follows the app's appearance. */
export type MessageAppearance = 'light' | 'dark' | 'app'

export type ComposeFormat = 'rich' | 'plain'

/** Row spacing in the message list. */
export type ListDensity = 'compact' | 'comfortable'

/** Which new mail gets a notification: everything, the Primary category, or people you know. */
export type NotifyFilter = 'all' | 'primary' | 'people'

/** How much of a message its notification shows. */
export type NotifyPreview = 'full' | 'sender' | 'none'
/** When a message shown in the reading pane or its own window is marked read. */
export type MarkReadMode = 'shown' | 'delay' | 'manual'

export interface Settings {
  /** Lines of message text shown under the subject in the list; 0 shows the title only. */
  listPreviewLines: 0 | 1 | 2 | 3
  listDensity: ListDensity
  /** A sender avatar on each row, with the account mark on its corner in the unified inbox. Comfortable layout only. */
  listAvatars: boolean
  /** 0 = manual only */
  checkIntervalMin: number
  loadRemoteContent: boolean
  /** Senders (an address) and domains whose remote content always loads, newest first. See remoteContent.ts. */
  remoteContentAllowed: string[]
  markRead: MarkReadMode
  appearance: Appearance
  messageAppearance: MessageAppearance
  /** Seconds a sent message can still be undone; 0 sends at once. */
  undoSendSec: number
  notifyNewMail: boolean
  notifyFilter: NotifyFilter
  /** Accounts that never notify. */
  notifyMutedAccounts: string[]
  notifySound: boolean
  notifyPreview: NotifyPreview
  /** No notifications from `quietStart` to `quietEnd` ("HH:MM", local time; may cross midnight). */
  quietHours: boolean
  quietStart: string
  quietEnd: string
  /** Unread inbox count on the taskbar button. */
  taskbarBadge: boolean
  /** Single-key shortcuts like Gmail's (j/k, e, #, r, c, /). */
  gmailShortcuts: boolean
  /** Group the list into conversations. */
  conversations: boolean
  /** Show category tabs (Primary, Social, …) above the inbox. */
  inboxCategories: boolean
  /** Ask before moving messages to the Bin. */
  confirmDelete: boolean
  composeFormat: ComposeFormat
  /** Account used for new messages when no mailbox account is selected. */
  defaultAccountId?: string
  /** Turn animations off in the app; Windows' own "Animation effects" setting also applies. */
  reduceMotion: boolean
  templates: Template[]
  /** Which Claude features may send message content (ADR 0001); all off by default. */
  contentOptIns: ContentOptIns
  /** Batched delivery: hold new Inbox mail and show it at `deliveryTimes`. */
  batchDelivery: boolean
  /** "HH:MM", local time, in order; 1 to 6. */
  deliveryTimes: string[]
  /** People whose mail is never held. */
  vips: Contact[]
  /** Show the Brief at the top of the Inbox after a Delivery that brought mail (Batched delivery only). */
  brief: boolean
  /** Announce the Morning brief (the day's first Delivery) when WinMail is in the background. */
  morningBriefNotify: boolean
  /** Newsletter magazine: move Newsletters out of the Inbox on the server and read them as issues. */
  newsletters: boolean
  /** One Magazine issue a day or a week. */
  magazinePeriod: 'day' | 'week'
  /** Weekly issues start on this day: 0 Sunday … 6 Saturday. */
  magazineWeekday: number
  /** Senders that are always or never Newsletters, newest first. */
  newsletterRules: NewsletterRuleEntry[]
  /** Windows: closing the main window hides it to the tray; notifications and timers keep running. */
  keepRunning: boolean
  /** Windows, installed app: start at sign-in, in the tray (needs `keepRunning`; otherwise the window shows). */
  startWithWindows: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  listPreviewLines: 2,
  listDensity: 'comfortable',
  listAvatars: false,
  checkIntervalMin: 5,
  loadRemoteContent: false,
  remoteContentAllowed: [],
  markRead: 'shown',
  appearance: 'system',
  messageAppearance: 'light',
  undoSendSec: 10,
  notifyNewMail: true,
  notifyFilter: 'all',
  notifyMutedAccounts: [],
  notifySound: true,
  notifyPreview: 'full',
  quietHours: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  taskbarBadge: true,
  gmailShortcuts: false,
  conversations: true,
  inboxCategories: true,
  confirmDelete: false,
  composeFormat: 'rich',
  defaultAccountId: '',
  reduceMotion: false,
  templates: [],
  contentOptIns: NO_OPT_INS,
  batchDelivery: false,
  deliveryTimes: ['09:00', '13:00', '17:00'],
  vips: [],
  brief: true,
  morningBriefNotify: true,
  newsletters: false,
  magazinePeriod: 'day',
  magazineWeekday: 1,
  newsletterRules: [],
  keepRunning: true,
  startWithWindows: false
}

export interface TestResult {
  ok: boolean
  stage?: 'imap' | 'smtp'
  error?: string
}

export interface MailChangedEvent {
  accountId: string
  path: string
  /** The folder's UIDs were renumbered: anything remembered about its messages is wrong. */
  reset?: boolean
}

/** New messages a mailbox is downloading; `incoming: 0` once the download finishes. */
export interface MailProgressEvent {
  accountId: string
  path: string
  incoming: number
}

/** A snoozed message and when it comes back. */
export interface SnoozedInfo {
  accountId: string
  messageId: string
  /** ISO time. */
  until: string
}

export interface WinMailApi {
  platform: string
  mica: boolean

  listAccounts(): Promise<Account[]>
  testAccount(input: AccountInput): Promise<TestResult>
  addAccount(input: AccountInput): Promise<Account>
  updateAccount(update: AccountUpdate): Promise<Account>
  removeAccount(id: string): Promise<void>
  /**
   * Opens Google sign-in in the browser, then verifies and saves the account. If that address is already added, it is
   * signed in again instead (`renewed`), which also moves a password account to OAuth.
   */
  addGoogleAccount(): Promise<AddGoogleResult>
  /** Signs an existing Google account in again; also moves a password account to OAuth. */
  reauthGoogleAccount(id: string): Promise<Account>
  cancelGoogleSignIn(): Promise<void>
  /** Which Google client sign-in uses: the person's own, the one built in, or none. Never includes the secret. */
  getGoogleClient(): Promise<GoogleClientInfo>
  /** Saves the person's own Google client (from a client_secret JSON file's text, or a typed ID and secret). */
  setGoogleClient(input: { json: string } | { clientId: string; clientSecret: string }): Promise<GoogleClientInfo>
  /** Removes the person's own client and goes back to the built-in one. */
  clearGoogleClient(): Promise<GoogleClientInfo>

  getSettings(): Promise<Settings>
  setSettings(settings: Settings): Promise<Settings>

  listMailboxes(accountId: string): Promise<MailboxInfo[]>
  listMessages(accountId: string, mailbox: string, limit?: number): Promise<MessageSummary[]>
  /** Server-side search; on Google accounts `query` accepts Gmail operators. Newest first. */
  search(accountId: string, mailbox: string, query: string, limit?: number): Promise<MessageSummary[]>
  /**
   * Runs a structured query: Gmail operators on Google accounts, IMAP SEARCH elsewhere. `mailbox` is searched
   * unless `query.folder` names another folder of the account. Newest first.
   */
  searchQuery(accountId: string, mailbox: string, query: MailQuery, limit?: number): Promise<MessageSummary[]>
  /** The account's labels with their names and colours, and whether its server can store them at all. */
  listLabels(accountId: string): Promise<AccountLabels>
  /**
   * Adds and removes labels. Null, unless the messages left `mailbox` because of it (a Gmail label taken off in
   * that label's own folder): then where they are now, so the change can be undone.
   */
  setLabels(accountId: string, mailbox: string, uids: number[], change: LabelChange, uidValidity?: string): Promise<MoveResult | null>
  /** A new label: a Gmail label on Google accounts, a keyword elsewhere. Returns the existing one if the name is taken. */
  createLabel(accountId: string, name: string, colour?: LabelColour): Promise<LabelInfo>
  /** Renames (on Gmail, on the server too) or recolours a label. */
  updateLabel(accountId: string, id: string, patch: { name?: string; colour?: LabelColour }): Promise<LabelInfo>
  /** Deletes a label and takes it off every message on the server. */
  deleteLabel(accountId: string, id: string): Promise<void>
  /** Every message of a Gmail conversation, from All Mail. Empty on other providers. */
  listThread(accountId: string, threadId: string): Promise<MessageSummary[]>
  getMessage(accountId: string, mailbox: string, uid: number, uidValidity?: string): Promise<MessageDetail>
  /** Raw RFC 822 source. */
  getSource(accountId: string, mailbox: string, uid: number, uidValidity?: string): Promise<string>
  setFlags(
    accountId: string,
    mailbox: string,
    uids: number[],
    flags: { seen?: boolean; flagged?: boolean },
    uidValidity?: string
  ): Promise<void>
  markAllRead(accountId: string, mailbox: string): Promise<number[]>
  /** Null when the messages were deleted for good or the server did not say where they went. */
  move(accountId: string, mailbox: string, uids: number[], target: MoveTarget, uidValidity?: string): Promise<MoveResult | null>
  moveTo(accountId: string, mailbox: string, uids: number[], dest: string, uidValidity?: string): Promise<MoveResult | null>
  /** Moves to the Snoozed folder; back to the inbox, unread, at `until` (ISO). */
  snooze(accountId: string, mailbox: string, uids: number[], until: string, uidValidity?: string): Promise<void>
  unsnooze(accountId: string, messageIds: string[]): Promise<MoveResult[]>
  /** When each snoozed message comes back. */
  listSnoozed(): Promise<SnoozedInfo[]>
  /** Changes when messages in the Snoozed folder come back; with null, forgets that they were snoozed. */
  setSnoozeTime(accountId: string, messageIds: string[], until: string | null): Promise<void>
  /** Deletes every message in the Bin or Junk for good; refused for other folders. Returns how many went. */
  emptyFolder(accountId: string, mailbox: string): Promise<number>
  saveAttachment(accountId: string, mailbox: string, uid: number, index: number, uidValidity?: string): Promise<string | null>
  /** Answers a calendar invitation: emails the organiser an iCalendar reply. Returns the invite with your answer. */
  answerInvite(accountId: string, mailbox: string, uid: number, answer: InviteAnswer, uidValidity?: string): Promise<CalendarInvite>
  /** Opens a message's invitation in the default calendar app (Outlook, Calendar) to add it there. */
  openInvite(accountId: string, mailbox: string, uid: number, uidValidity?: string): Promise<void>
  /** Save dialog for text, e.g. a message's source. */
  saveText(defaultName: string, text: string): Promise<string | null>
  /** Prints a complete HTML document. */
  print(html: string): Promise<void>
  /** RFC 8058 one-click unsubscribe. */
  unsubscribe(url: string): Promise<void>

  /** File picker for attachments. */
  pickAttachments(): Promise<OutgoingAttachment[]>
  /** Disk path of a file dropped into the window. */
  pathForFile(file: File): string
  /** Files dropped or pasted into Compose, ready to attach; folders and unsaved items are refused. */
  addDroppedFiles(files: File[]): Promise<OutgoingAttachment[]>
  /** Saves a pasted image to a temporary file so it can be attached. */
  saveClipboardImage(file: File): Promise<OutgoingAttachment>
  send(input: SendInput): Promise<void>
  /** Sends after the undo delay (`undoSendSec`); `cancelScheduled(id)` takes it back until then. */
  queueSend(input: SendInput): Promise<QueuedSend>
  /** Undo-send messages that failed since the last call, for reopening in Compose. */
  takeFailedSends(): Promise<FailedSend[]>
  /** A queued or scheduled message was sent, or failed. */
  onOutbox(cb: (e: OutboxEvent) => void): () => void
  /** Saves to Drafts, replacing `input.draftUid`; returns the new copy's UID when known. */
  saveDraft(input: SendInput): Promise<number | null>
  deleteDraft(accountId: string, uid: number): Promise<void>
  /** A saved draft, attachments extracted to temporary files, ready for Compose. */
  openDraft(accountId: string, mailbox: string, uid: number, uidValidity?: string): Promise<SendInput>
  scheduleSend(input: SendInput, sendAt: string): Promise<ScheduledInfo>
  listScheduled(): Promise<ScheduledInfo[]>
  /** Removes it from the queue and returns it for editing. */
  cancelScheduled(id: string): Promise<SendInput>
  /** Send now: a scheduled message goes out after the undo delay instead; `cancelScheduled` still takes it back. */
  sendScheduledNow(id: string): Promise<QueuedSend>
  onScheduledChanged(cb: () => void): () => void

  /** Sent messages waiting for a reply, nudged ones first, then by when they come back. */
  listWaiting(): Promise<WaitingInfo[]>
  /** Stops waiting for a reply; returns the item so it can be put back with `restoreWaiting`. */
  stopWaiting(id: string): Promise<WaitingInfo>
  restoreWaiting(item: WaitingInfo): Promise<void>
  /** Waits `days` more from now; a nudged message goes back to waiting. */
  waitLonger(id: string, days: number): Promise<WaitingInfo>
  /** The sent copy of a waited-for message, found in Sent by its Message-ID; null if it is not there. */
  waitingMessage(id: string): Promise<MessageSummary | null>
  /** A sent message's copy in Sent (or All Mail on Gmail), by Message-ID; null when it isn't there (yet). */
  findSent(accountId: string, messageId: string): Promise<MessageSummary | null>
  onWaitingChanged(cb: () => void): () => void
  /** A nudge notification was clicked. */
  onWaitingOpen(cb: (e: WaitingOpenEvent) => void): () => void

  /** Batched delivery: whether it is on, what is held, and the next Delivery. */
  getDelivery(): Promise<DeliveryState>
  /** Shows held mail now (Deliver Now). */
  deliverNow(): Promise<DeliveryState>
  /** The last Deliveries, newest first. */
  listDeliveries(): Promise<DeliveryRecord[]>
  /** Batching was turned on or off, its times changed, or a Delivery happened: held mail may show now. */
  onDeliveryChanged(cb: () => void): () => void
  /**
   * The Brief's Claude-written paragraph for a Delivery record. Sends the sender, subject and preview of each message
   * it delivered, so it is refused unless the Brief Content opt-in is on (ADR 0001).
   */
  briefSummary(recordId: string): Promise<string>
  /** The Morning brief notification was clicked: show All Inboxes with the Brief. */
  onShowBrief(cb: () => void): () => void

  /** Newsletter magazine: how many Newsletters are already in the Inboxes (the newest 2,000 messages of each). */
  countInboxNewsletters(): Promise<number>
  /** Moves the Newsletters already in the Inboxes to Newsletters; returns how many moved. */
  moveInboxNewsletters(): Promise<number>
  /**
   * Saves (or with null removes) a sender rule. With `message`, also moves it: "never" back to the Inbox, "always"
   * to Newsletters.
   */
  setNewsletterRule(sender: Address, rule: 'always' | 'never' | null, message?: MessageRef): Promise<void>
  /** Newsletters were moved, or the feature or its rules changed. */
  onNewslettersChanged(cb: () => void): () => void

  /** Unsubscribe audit: the mailing lists of the last 90 days, least opened first. Asks every enabled account's server. */
  scanMailingLists(): Promise<AuditResult>
  /**
   * Leaves the lists (keys from the last scan): one-click POST or an email sent from the account that gets the list.
   * Web-page-only lists are not done (the window opens their page). With `moveToBin`, their scanned messages go too.
   */
  unsubscribeLists(keys: string[], opts: { moveToBin: boolean }): Promise<UnsubscribeResult[]>

  /** Whether a Claude API key is saved. */
  aiAvailable(): Promise<boolean>
  /** Saves the key (encrypted), or removes it with null. */
  setAiKey(key: string | null): Promise<void>
  ai(input: AiInput): Promise<string>
  /** Turns a question about the user's mail into a structured query with Claude. Sends only the question. */
  aiSearch(question: string): Promise<MailQuery>

  /** The account's address book plus people from its mail, best match first. */
  listContacts(accountId: string): Promise<Contact[]>
  /** Recipient suggestions for mail from this account: its contacts, then other accounts', then the user's own addresses. */
  suggestContacts(accountId: string): Promise<Contact[]>
  contactsStatus(accountId: string): Promise<ContactsStatus>
  /** Removes an address from the account's suggestions until something is sent to it again. */
  hideContact(accountId: string, email: string): Promise<void>
  /** Fires when an account's contacts finish loading or change. */
  onContactsChanged(cb: (accountId: string) => void): () => void

  /** Folder list as last saved on this PC; null when nothing has been saved for the account. */
  cachedMailboxes(accountId: string): Promise<MailboxInfo[] | null>
  /**
   * A folder's newest messages as last saved on this PC, without asking the server; null when the folder has
   * not been synced. `view` is a Gmail search such as `category:promotions`, saved from the last time it ran.
   */
  cachedList(
    accountId: string,
    mailbox: string,
    limit: number,
    view?: string
  ): Promise<{ messages: MessageSummary[]; more: boolean } | null>
  /** Bytes the saved mail takes on disk. */
  cacheSize(): Promise<number>
  /** Deletes the saved mail; it is saved again as mail is read. */
  clearCache(): Promise<void>

  onMailChanged(cb: (e: MailChangedEvent) => void): () => void
  onMailProgress(cb: (e: MailProgressEvent) => void): () => void
  onOpenMessage(cb: (e: OpenMessageEvent) => void): () => void
  /** Main window: a mailto: link was clicked in some window; open it as a new message. */
  onMailto(cb: (e: MailtoEvent) => void): () => void
  /** The address of the link under the pointer in this window, '' when none (Chromium's `update-target-url`). */
  onLinkHover(cb: (url: string) => void): () => void
  /** Main window: Check for New Mail was picked in the tray icon's menu. */
  onCheckMail(cb: () => void): () => void

  /** Shows a sample new-mail notification with the current settings. */
  testNotification(): Promise<void>
  /** Draws sender pictures for notifications, as PNG data URLs; the main window answers. */
  onNotificationAvatar(draw: (name: string, email: string) => Promise<string>): () => void
  /** Unread count on the taskbar button: `image` is the badge as a PNG data URL, null clears it. */
  setTaskbarBadge(count: number, image: string | null): void

  /** Opens the Windows emoji picker at the cursor. */
  showEmojiPanel(): void
  /** The window is about to close: save open drafts, then call `closeReady()`. */
  onCloseRequested(cb: () => void): () => void
  closeReady(): void

  /**
   * Pop-out compose windows: a card moves to a window of its own and back. The payloads belong to
   * the renderer; the main process only carries them.
   */
  openComposeWindow(payload: unknown): Promise<void>
  /** In a pop-out window: what it was opened with. */
  popoutPayload(): Promise<unknown | null>
  /** Ids of the pop-out windows that are open. */
  listPopouts(): Promise<string[]>
  /** In a pop-out window: the server draft its card is saved as now. */
  popoutDraft(accountId: string, uid: number): void
  /** Brings forward the pop-out holding that draft; false when none does. */
  focusPopoutDraft(accountId: string, uid: number): Promise<boolean>
  /** In a pop-out window: tells the main window something, e.g. to take the card back. */
  popoutSend(message: unknown): void
  onPopoutMessage(cb: (message: unknown) => void): () => void

  /** Opens a message in a window of its own (double-click in the list), or focuses the one showing it. */
  openMessageWindow(summary: MessageSummary): Promise<void>
  /** In a message window: the message it shows. */
  messageWindowPayload(): Promise<MessageSummary | null>
}
