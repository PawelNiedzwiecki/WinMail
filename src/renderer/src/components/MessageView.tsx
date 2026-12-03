import {
  Mail,
  Paperclip,
  Flag,
  ImageOff,
  Reply,
  ReplyAll,
  Forward,
  SquarePen,
  Ellipsis,
  MailMinus,
  Sparkles,
  X,
  Layers,
  Tag,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown
} from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Address,
  InviteAnswer,
  LabelInfo,
  MessageAppearance,
  MessageDetail,
  MessageSummary,
  Unsubscribe
} from '@shared/types'
import { markedTitle, type TextPart } from '@shared/trackers'
import { domainAllowable, domainOf, remoteAllowedBy } from '@shared/remoteContent'
import { LabelChips } from './LabelChips'
import { api } from '../api'
import { Collapse } from './Collapse'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { formatFullDate, formatSize, initials } from '../format'
import { usePrefersDark } from '../usePrefersDark'
import { canReplyAll } from '../compose/actions'
import type { ReplyMode } from '../compose/sessions'
import { HtmlBody, hasRemoteContent } from './HtmlBody'
import { InviteCard } from './InviteCard'
import { InlineReply } from './compose/InlineReply'
import { UnsubscribeDialog } from './UnsubscribeDialog'
import { TrackerBanner } from './TrackerBanner'
import { shieldMessage } from '../trackerShield'

/** The summary panel: asked for (text null), shown, failed, or turned away because Summarise's opt-in is off. */
export interface AiSummaryState {
  key: string
  text: string | null
  error: string | null
  /** Summarise's Content opt-in is off: nothing was sent, the panel points to Settings. */
  off?: boolean
}

interface Props {
  summary: MessageSummary | null
  detail: MessageDetail | null
  error: string | null
  /** Remote images may load: the setting, or this message's "Load Remote Content". */
  allowRemote: boolean
  onAllowRemote: () => void
  /** Senders and domains whose remote content always loads (Settings > General > Privacy). */
  remoteAllowed?: string[]
  /** "Always load from …": remembers an address or a domain. Without it the banner offers only this message. */
  onAlwaysAllowRemote?: (entry: string) => void
  messageAppearance: MessageAppearance
  onSaveAttachment: (index: number) => void
  /** The reply open under this message, if any. */
  inlineReplyId: string | null
  /** A message in a Drafts folder: opens for editing instead of replying. */
  isDraft: boolean
  onReply: (mode: ReplyMode) => void
  onEditDraft: () => void
  /** Other messages of the conversation, oldest first. */
  thread?: MessageSummary[]
  /** Reply, Reply All or Forward inside an opened earlier message. */
  onThreadReply?: (mode: ReplyMode, m: MessageSummary, detail: MessageDetail) => void
  onThreadSaveAttachment?: (m: MessageSummary, index: number) => void
  /** An earlier message in Drafts: opens for editing instead of replying. */
  isThreadDraft?: (m: MessageSummary) => boolean
  /** More than one message selected. */
  multiCount?: number
  /** The "…" menu: print, show original, summarise, move, snooze. */
  moreItems?: () => MenuItem[]
  /** AI summary of this message, while asked for or shown. */
  aiSummary?: AiSummaryState | null
  onCloseSummary?: () => void
  /** Opens Settings > Claude, where Summarise's Content opt-in is. */
  onOpenAiSettings?: () => void
  onUnsubscribe?: (u: Unsubscribe) => void
  /** RSVP to the message's calendar invitation; rejects when it couldn't be sent. */
  onAnswerInvite?: (answer: InviteAnswer) => Promise<void>
  onOpenInvite?: () => void
  /** The message's labels with names and colours; chips under the subject when there are any. */
  labels?: LabelInfo[]
  /** Opens the label picker; also shows the tag button in the header. */
  onEditLabels?: () => void
  onOpenLabel?: (label: LabelInfo) => void
  onRemoveLabel?: (label: LabelInfo) => void
}

const fmtList = (list: Address[]) =>
  list.map((a) => (a.name && a.name !== a.email ? `${a.name} <${a.email}>` : a.email)).join(', ')

export function MessageView({
  summary,
  detail,
  error,
  allowRemote,
  onAllowRemote,
  remoteAllowed = [],
  onAlwaysAllowRemote,
  messageAppearance,
  onSaveAttachment,
  inlineReplyId,
  isDraft,
  onReply,
  onEditDraft,
  thread,
  onThreadReply,
  onThreadSaveAttachment,
  isThreadDraft,
  multiCount = 0,
  moreItems,
  aiSummary: ai,
  onCloseSummary,
  onOpenAiSettings,
  onUnsubscribe,
  onAnswerInvite,
  onOpenInvite,
  labels,
  onEditLabels,
  onOpenLabel,
  onRemoveLabel
}: Props) {
  const appDark = usePrefersDark()
  const dark = messageAppearance === 'app' ? appDark : messageAppearance === 'dark'
  const [more, setMore] = useState<{ x: number; y: number } | null>(null)
  const [alwaysMenu, setAlwaysMenu] = useState<{ x: number; y: number } | null>(null)
  // The list banner stays closed for the message it was dismissed (or unsubscribed) on.
  const [listHidden, setListHidden] = useState<string | null>(null)
  const [confirmUnsub, setConfirmUnsub] = useState(false)
  // Tracking pixels out and links cleaned before anything is shown (see trackerShield.ts).
  const shield = useMemo(() => (detail ? shieldMessage(detail) : null), [detail])

  if (multiCount > 1) {
    return (
      <section className="viewer viewer-empty">
        <Layers size={48} strokeWidth={1} />
        <p>{multiCount} Messages Selected</p>
      </section>
    )
  }

  if (!summary) {
    return (
      <section className="viewer viewer-empty">
        <Mail size={48} strokeWidth={1} />
        <p>No Message Selected</p>
      </section>
    )
  }

  const m = detail ?? summary
  // Asked after the pixels are gone: a message whose only remote image was a pixel has nothing to load.
  const remote = shield?.html ? hasRemoteContent(shield.html) : false
  const trackerCount = shield ? shield.report.pixels.length + shield.report.links.length : 0
  const sender = m.from.name || m.from.email

  return (
    <section className="viewer">
      <div className="viewer-scroll">
        {thread && thread.length > 0 && (
          <Thread
            key={summary.key}
            messages={thread}
            allowRemote={(t) => allowRemote || !!remoteAllowedBy(t.from.email, remoteAllowed)}
            dark={dark}
            appDark={appDark}
            onReply={onThreadReply}
            onSaveAttachment={onThreadSaveAttachment}
            isDraft={isThreadDraft}
          />
        )}
        <header className="msg-header">
          <div className="avatar">{initials(m.from.name || m.from.email)}</div>
          <div className="msg-meta">
            <div className="msg-line">
              <span className="msg-from" title={m.from.email}>
                {m.from.name || m.from.email}
              </span>
              <span className="msg-date">{formatFullDate(m.date)}</span>
            </div>
            <div className="msg-subject">
              {m.subject}
              {m.flagged && <Flag size={12} className="msg-flag" fill="currentColor" />}
            </div>
            {(!!labels?.length || onEditLabels) && (
              <div className="msg-labels">
                <LabelChips labels={labels ?? []} max={12} onOpen={onOpenLabel} onRemove={onRemoveLabel} />
                {onEditLabels && (
                  <button
                    className={`msg-label-add${labels?.length ? '' : ' is-empty'}`}
                    title="Labels…"
                    aria-label="Labels…"
                    onClick={onEditLabels}
                  >
                    <Tag size={11} />
                    {labels?.length ? null : <span>Add label</span>}
                  </button>
                )}
              </div>
            )}
            <div className="msg-to">
              To: <span>{fmtList(m.to) || '(undisclosed recipients)'}</span>
            </div>
            {detail && detail.cc.length > 0 && (
              <div className="msg-to">
                Cc: <span>{fmtList(detail.cc)}</span>
              </div>
            )}
            {detail && detail.bcc.length > 0 && (
              <div className="msg-to">
                Bcc: <span>{fmtList(detail.bcc)}</span>
              </div>
            )}
          </div>
          {moreItems && (
            <button
              className="tb-btn msg-more"
              title="More"
              aria-label="More"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setMore({ x: r.right - 200, y: r.bottom + 4 })
              }}
            >
              <Ellipsis size={17} />
            </button>
          )}
        </header>
        {more && moreItems && <ContextMenu x={more.x} y={more.y} items={moreItems()} onClose={() => setMore(null)} />}

        {/* Banners grow in when they arrive or close; keyed by message so switching swaps them instantly. */}
        <Collapse key={`ai-${summary.key}`} open={!!ai}>
          {ai && (
            <div className="ai-summary">
              <div className="ai-summary-head">
                <Sparkles size={14} />
                <span>Summary</span>
                {!ai.off && (
                  <span className="ai-sent" title="The sender, subject and text of this message were sent to Claude">
                    Sent to Claude
                  </span>
                )}
                <button className="sq-btn" title="Close" aria-label="Close summary" onClick={onCloseSummary}>
                  <X size={13} />
                </button>
              </div>
              {ai.off ? (
                <div className="ai-summary-off">
                  <span>Summarise sends this message to Claude, so it is off until you turn it on.</span>
                  {onOpenAiSettings && (
                    <button className="btn" onClick={onOpenAiSettings}>
                      Turn on in Settings
                    </button>
                  )}
                </div>
              ) : ai.error ? (
                <div className="ai-summary-error">{ai.error}</div>
              ) : ai.text === null ? (
                <div className="ai-summary-loading">
                  <span className="spinner" /> Summarising…
                </div>
              ) : (
                <div className="ai-summary-text">{ai.text}</div>
              )}
            </div>
          )}
        </Collapse>

        <Collapse key={`list-${summary.key}`} open={!!detail?.unsubscribe && !!onUnsubscribe && listHidden !== summary.key}>
          <div className="list-banner">
            <div className="list-banner-icon">
              <MailMinus size={15} />
            </div>
            <div className="list-banner-text">
              <strong>Mailing list</strong>
              <span>Not interested? Stop getting emails from {sender}.</span>
            </div>
            <button className="list-banner-action" onClick={() => setConfirmUnsub(true)}>
              Unsubscribe
            </button>
            <button
              className="sq-btn list-banner-close"
              title="Dismiss"
              aria-label="Dismiss"
              onClick={() => setListHidden(summary.key)}
            >
              <X size={13} />
            </button>
          </div>
        </Collapse>
        <AnimatePresence>
          {confirmUnsub && detail?.unsubscribe && onUnsubscribe && (
            <UnsubscribeDialog
              key="unsubscribe"
              sender={sender}
              unsubscribe={detail.unsubscribe}
              onClose={() => setConfirmUnsub(false)}
              onConfirm={() => {
                setListHidden(summary.key)
                onUnsubscribe(detail.unsubscribe!)
              }}
            />
          )}
        </AnimatePresence>

        <Collapse key={`tracker-${summary.key}`} open={trackerCount > 0}>
          {shield && <TrackerBanner report={shield.report} />}
        </Collapse>

        <Collapse key={`remote-${summary.key}`} open={remote && !allowRemote}>
          <div className="remote-banner">
            <ImageOff size={14} />
            <span>This message contains remote content.</span>
            <button className="btn btn-small" onClick={onAllowRemote}>
              Load Content
            </button>
            {onAlwaysAllowRemote && m.from.email.includes('@') && (
              <button
                className="btn btn-small"
                aria-haspopup="menu"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setAlwaysMenu({ x: r.right - 240, y: r.bottom + 4 })
                }}
              >
                Always <ChevronDown size={12} />
              </button>
            )}
          </div>
        </Collapse>
        {alwaysMenu && onAlwaysAllowRemote && (
          <ContextMenu
            x={alwaysMenu.x}
            y={alwaysMenu.y}
            onClose={() => setAlwaysMenu(null)}
            items={[
              { label: `Always load from ${m.from.email.toLowerCase()}`, onSelect: () => onAlwaysAllowRemote(m.from.email) },
              ...(domainAllowable(m.from.email)
                ? [{ label: `Always load from anyone at ${domainOf(m.from.email)}`, onSelect: () => onAlwaysAllowRemote(domainOf(m.from.email)) }]
                : [])
            ]}
          />
        )}

        {detail?.invite && onAnswerInvite && onOpenInvite && (
          <InviteCard invite={detail.invite} onAnswer={onAnswerInvite} onOpen={onOpenInvite} />
        )}

        {/* Attachments sit above the body, so they're found without scrolling past a long message. */}
        {detail && detail.attachments.length > 0 && <Attachments list={detail.attachments} onSave={onSaveAttachment} />}

        {error && <div className="list-error">{error}</div>}
        {!detail && !error && <MessageSkeleton />}

        {detail &&
          shield &&
          (shield.html !== null ? (
            <div className={`msg-body-html ${dark ? 'is-dark' : ''}`} data-quote-key={summary.key}>
              <HtmlBody html={shield.html} allowRemote={allowRemote} dark={dark} />
            </div>
          ) : (
            // Plain text follows the app unless the setting asks for the other look.
            <article
              className={`msg-body ${dark === appDark ? '' : `msg-body-card ${dark ? 'is-dark' : 'is-light'}`}`}
              data-quote-key={summary.key}
            >
              <LinkifiedText parts={shield.parts ?? []} />
            </article>
          ))}

        {/* Stays mounted while the message loads, so a reply being written is never lost. */}
        {inlineReplyId ? (
          <InlineReply id={inlineReplyId} />
        ) : isDraft ? (
          <div className="draft-bar">
            <span>This message is a draft.</span>
            <button className="btn btn-primary" onClick={onEditDraft}>
              <SquarePen size={14} /> Continue Editing
            </button>
          </div>
        ) : detail ? (
          <div className="reply-buttons">
            <button className="reply-btn" onClick={() => onReply('reply')}>
              <Reply size={15} /> Reply
            </button>
            {canReplyAll(summary, detail) && (
              <button className="reply-btn" onClick={() => onReply('all')}>
                <ReplyAll size={15} /> Reply All
              </button>
            )}
            <button className="reply-btn" onClick={() => onReply('forward')}>
              <Forward size={15} /> Forward
            </button>
          </div>
        ) : null}
      </div>
    </section>
  )
}

/** Generic paragraphs in grey, shown until the message text arrives. */
const SKELETON: (number | null)[] = [92, 100, 86, 64, null, 98, 90, 72, null, 100, 95, 40]

function MessageSkeleton({ compact }: { compact?: boolean }) {
  const lines = compact ? SKELETON.slice(0, 4) : SKELETON
  return (
    <div className={`msg-skeleton ${compact ? 'is-compact' : ''}`} role="status" aria-busy="true" aria-label="Loading message">
      {!compact && <div className="skel-banner" />}
      {lines.map((w, i) =>
        w === null ? <div key={i} className="msg-skeleton-gap" /> : <div key={i} className="skel-line" style={{ width: `${w}%` }} />
      )}
    </div>
  )
}

type ThreadProps = {
  dark: boolean
  appDark: boolean
  onReply?: Props['onThreadReply']
  onSaveAttachment?: Props['onThreadSaveAttachment']
  isDraft?: Props['isThreadDraft']
}

/** The conversation's earlier messages. Unread ones start open; Expand all opens the rest. */
function Thread({
  messages,
  allowRemote,
  ...rest
}: ThreadProps & { messages: MessageSummary[]; allowRemote: (m: MessageSummary) => boolean }) {
  // Whether each was unread when first listed: opening the conversation marks it read a moment later.
  const unread = useRef(new Map<string, boolean>())
  for (const m of messages) if (!unread.current.has(m.key)) unread.current.set(m.key, !m.seen)
  /** What the reader opened or closed since. */
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const isOpen = (key: string) => chosen[key] ?? unread.current.get(key)!
  const allOpen = messages.every((m) => isOpen(m.key))

  return (
    <div className="thread-wrap">
      {messages.length > 1 && (
        <div className="thread-tools">
          <button className="btn btn-small" onClick={() => setChosen(Object.fromEntries(messages.map((m) => [m.key, !allOpen])))}>
            {allOpen ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>
      )}
      <div className="thread">
        {messages.map((m) => (
          <ThreadItem
            key={m.key}
            m={m}
            open={isOpen(m.key)}
            onToggle={() => setChosen((c) => ({ ...c, [m.key]: !isOpen(m.key) }))}
            allowRemote={allowRemote(m)}
            {...rest}
          />
        ))}
      </div>
    </div>
  )
}

/** An earlier message of the conversation: a one-line summary that opens to its body and actions. */
function ThreadItem({
  m,
  open,
  onToggle,
  allowRemote,
  dark,
  appDark,
  onReply,
  onSaveAttachment,
  isDraft
}: ThreadProps & { m: MessageSummary; open: boolean; onToggle: () => void; allowRemote: boolean }) {
  const [detail, setDetail] = useState<MessageDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shield = useMemo(() => (detail ? shieldMessage(detail) : null), [detail])

  useEffect(() => {
    if (!open || detail) return
    let live = true
    api
      .getMessage(m.accountId, m.mailbox, m.uid, m.uidValidity)
      .then((d) => live && setDetail(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [open, detail, m.accountId, m.mailbox, m.uid])

  return (
    <div className={`thread-item ${open ? 'is-open' : ''}`}>
      <button className="thread-head" onClick={onToggle} aria-expanded={open}>
        <span className="avatar avatar-small">{initials(m.from.name || m.from.email)}</span>
        <span className="thread-from">{m.from.name || m.from.email}</span>
        {!open && <span className="thread-preview">{m.preview}</span>}
        <span className="thread-date">{formatFullDate(m.date)}</span>
      </button>
      <Collapse open={open}>
        <div className="thread-body">
          {error && <div className="list-error">{error}</div>}
          {!detail && !error && <MessageSkeleton compact />}
          {detail && detail.attachments.length > 0 && onSaveAttachment && (
            <Attachments list={detail.attachments} onSave={(i) => onSaveAttachment(m, i)} />
          )}
          {detail &&
            shield &&
            (shield.html !== null ? (
              <div className={`msg-body-html ${dark ? 'is-dark' : ''}`} data-quote-key={m.key}>
                <HtmlBody html={shield.html} allowRemote={allowRemote} dark={dark} />
              </div>
            ) : (
              <article
                className={`msg-body ${dark === appDark ? '' : `msg-body-card ${dark ? 'is-dark' : 'is-light'}`}`}
                data-quote-key={m.key}
              >
                <LinkifiedText parts={shield.parts ?? []} />
              </article>
            ))}
          {detail && onReply && (
            <div className="reply-buttons thread-actions">
              {isDraft?.(m) ? (
                <button className="reply-btn" onClick={() => onReply('reply', m, detail)}>
                  <SquarePen size={15} /> Continue Editing
                </button>
              ) : (
                <>
                  <button className="reply-btn" onClick={() => onReply('reply', m, detail)}>
                    <Reply size={15} /> Reply
                  </button>
                  {canReplyAll(m, detail) && (
                    <button className="reply-btn" onClick={() => onReply('all', m, detail)}>
                      <ReplyAll size={15} /> Reply All
                    </button>
                  )}
                  <button className="reply-btn" onClick={() => onReply('forward', m, detail)}>
                    <Forward size={15} /> Forward
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </Collapse>
    </div>
  )
}

function Attachments({ list, onSave }: { list: MessageDetail['attachments']; onSave: (index: number) => void }) {
  return (
    <div className="attachments">
      {list.map((a) => (
        <button key={a.index} className="attachment" title={`Save ${a.filename}`} onClick={() => onSave(a.index)}>
          <Paperclip size={14} />
          <span>{a.filename}</span>
          <span className="attachment-size">{formatSize(a.size)}</span>
        </button>
      ))}
    </div>
  )
}

/** Plain text with its web addresses as links; links the shield marked say so on hover. */
function LinkifiedText({ parts }: { parts: TextPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        'href' in p ? (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className={p.change === 'marked' ? 'tracked-link' : undefined}
            title={p.change === 'marked' ? markedTitle(p.via) : undefined}
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        )
      )}
    </>
  )
}
