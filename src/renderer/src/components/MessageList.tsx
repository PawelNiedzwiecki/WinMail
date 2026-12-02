import { Flag, Paperclip } from 'lucide-react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type UIEvent } from 'react'
import type { AccountLabels, LabelInfo, ListDensity, MessageSummary } from '@shared/types'
import { LabelChips, labelsFor } from './LabelChips'
import { formatListDate } from '../format'
import { useReduceMotion } from '../motion'

const ROW_MS = 0.18

const ACCOUNT_COLOURS = ['blue', 'yellow', 'teal', 'pink', 'purple', 'orange', 'green', 'red'] as const
/** A steady colour per account (from its id), so the dot on a row means the same thing every time. */
export function accountColour(accountId: string): string {
  let h = 0
  for (const ch of accountId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `var(--label-${ACCOUNT_COLOURS[h % ACCOUNT_COLOURS.length]})`
}

/**
 * A message that arrives grows in and one that leaves collapses, so the rows around it slide
 * instead of jumping. `instant` (a new folder, category or search) skips both, so a wholesale
 * swap doesn't animate every row at once. It reaches leaving rows through AnimatePresence's custom.
 */
const rowVariants: Variants = {
  hidden: { opacity: 0, height: 0 },
  shown: { opacity: 1, height: 'auto', transition: { duration: ROW_MS, ease: 'easeOut' } },
  gone: (instant: boolean) =>
    instant
      ? { opacity: 0, transition: { duration: 0 } }
      : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, transition: { duration: ROW_MS, ease: 'easeOut' } }
}

interface Props {
  /** Lines of message text under the subject; 0 = title only. */
  previewLines: 0 | 1 | 2 | 3
  density: ListDensity
  title: string
  subtitle?: string
  messages: MessageSummary[]
  selectedKey: string | null
  loading: boolean
  /** A different list is loading: show placeholder rows instead of the previous list. */
  switching?: boolean
  /** Background activity shown in the footer, e.g. "Checking for new mail…". */
  status?: { text: string; busy: boolean } | null
  /** Errors or the Offline note above the rows; null when there is nothing to say. */
  error: ReactNode
  /** account id -> label, shown on rows in the unified inbox */
  accountLabels?: Record<string, string>
  /** Older messages exist on the server beyond what is loaded. */
  hasMore?: boolean
  /** Messages with a reply being written, tagged "Draft". */
  draftKeys?: Set<string>
  /** Messages picked with Ctrl or Shift, besides the selected one. */
  checkedKeys?: Set<string>
  /** Message key -> messages in its conversation, when more than one. */
  threadCounts?: Map<string, number>
  /** Tabs above the list, e.g. Gmail inbox categories. */
  tabs?: ReactNode
  /** What the list shows (folder, category, search); when it changes, rows swap without animating. */
  view?: string
  /** Only unread messages are listed; the header has the toggle when `onUnreadOnly` is set. */
  unreadOnly?: boolean
  onUnreadOnly?: (on: boolean) => void
  onSelect: (key: string, mods?: { toggle: boolean; range: boolean }) => void
  /** Double-click or Enter on a row. */
  onOpen?: (key: string) => void
  /** Right-click on a row; the row is selected first. */
  onContextMenu?: (key: string, x: number, y: number) => void
  onLoadMore?: () => void
  /** A remembered list is shown again: scroll to `top`. Applied once per `n`. */
  restoreScroll?: { n: number; top: number } | null
  /** The list was scrolled, so the place can be remembered. */
  onScrollTop?: (top: number) => void
  /** accountId -> labels, for the chips on each row. */
  labelSets?: Record<string, AccountLabels>
  /** A label not drawn on rows: the one the list is showing (a Gmail label folder or a label view). */
  hideLabel?: string
  /** A chip was clicked: show the messages with that label. */
  onOpenLabel?: (accountId: string, label: LabelInfo) => void
}

export function MessageList(p: Props) {
  const listId = useId()
  const unread = p.messages.filter((m) => !m.seen).length
  const showSkeleton = p.loading && (p.messages.length === 0 || !!p.switching)
  const selectedRef = useRef<HTMLButtonElement>(null)
  const activeIndex = p.selectedKey ? p.messages.findIndex((m) => m.key === p.selectedKey) : -1
  const activeRowId = activeIndex >= 0 ? `${listId}-row-${activeIndex}` : undefined
  const reduceMotion = useReduceMotion()
  const shownView = useRef(p.view)
  // A remembered list coming back swaps its rows in at once too, so the restored scroll lands on full-height rows.
  const restoredN = useRef(p.restoreScroll?.n)
  const instant = reduceMotion || shownView.current !== p.view || restoredN.current !== p.restoreScroll?.n
  useEffect(() => {
    shownView.current = p.view
  }, [p.view])

  // Before the selected row is scrolled into view below, so a restored selection stays where it was.
  const scrollRef = useRef<HTMLDivElement>(null)
  /** The restored offset, applied again once the old list's rows have left (they take up room until then). */
  const pendingTop = useRef<number | null>(null)
  useLayoutEffect(() => {
    restoredN.current = p.restoreScroll?.n
    if (!p.restoreScroll || !scrollRef.current) return
    scrollRef.current.scrollTop = pendingTop.current = p.restoreScroll.top
    const t = window.setTimeout(() => (pendingTop.current = null), 300)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.restoreScroll?.n])
  const onExitComplete = () => {
    if (pendingTop.current !== null && scrollRef.current) scrollRef.current.scrollTop = pendingTop.current
  }

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [p.selectedKey])

  // Older messages load on their own as the end of the list comes into view.
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    p.onScrollTop?.(el.scrollTop)
    if (p.hasMore && !p.loading && el.scrollHeight - el.scrollTop - el.clientHeight < 200) p.onLoadMore?.()
  }

  return (
    <section
      className={`list density-${p.density}`}
      style={{ '--preview-lines': p.previewLines } as CSSProperties}
    >
      <header className="list-header">
        <div className="list-heading">
          <h1>{p.title}</h1>
          <span className="list-sub">
            {p.subtitle ? `${p.subtitle} · ` : ''}
            {showSkeleton
              ? 'Loading…'
              : p.unreadOnly
                ? `${unread} unread`
                : `${p.messages.length} ${p.messages.length === 1 ? 'message' : 'messages'}${unread ? `, ${unread} unread` : ''}`}
            {p.accountLabels && (
              <span className="list-accounts">
                {Object.entries(p.accountLabels).map(([id, name]) => (
                  <span key={id} className="list-account" style={{ '--acct': accountColour(id) } as CSSProperties}>
                    {name}
                  </span>
                ))}
              </span>
            )}
          </span>
        </div>
        {p.onUnreadOnly && (
          <button
            className={`list-filter ${p.unreadOnly ? 'is-on' : ''}`}
            aria-pressed={!!p.unreadOnly}
            title={p.unreadOnly ? 'Show all messages' : 'Show only unread messages'}
            onClick={() => p.onUnreadOnly?.(!p.unreadOnly)}
          >
            <span className="list-filter-dot" />
            Unread
          </button>
        )}
      </header>
      {p.tabs}
      {p.error}
      <div
        ref={scrollRef}
        className="list-scroll"
        role="listbox"
        aria-label={p.title || 'Messages'}
        aria-multiselectable
        aria-activedescendant={activeRowId}
        tabIndex={0}
        onScroll={onScroll}
      >
        {showSkeleton && <ListSkeleton previewLines={p.previewLines} />}
        {!p.loading && p.messages.length === 0 && !p.error && (
          <div className="list-empty">{p.unreadOnly ? 'No unread messages' : 'No messages'}</div>
        )}
        {!showSkeleton && (
          <AnimatePresence initial={false} custom={instant} onExitComplete={onExitComplete}>
            {p.messages.map((m, i) => {
              const selected = m.key === p.selectedKey || !!p.checkedKeys?.has(m.key)
              const count = p.threadCounts?.get(m.key)
              const isDraft = !!p.draftKeys?.has(m.key)
              const dateLabel = formatListDate(m.date)
              const sender = m.from.name || m.from.email
              const accessibleName = [
                !m.seen ? 'Unread' : '',
                m.flagged ? 'flagged' : '',
                isDraft ? 'Draft' : '',
                sender,
                count && count > 1 ? `${count} messages` : '',
                m.subject || '(no subject)',
                m.hasAttachments ? 'has attachment' : '',
                dateLabel
              ]
                .filter(Boolean)
                .join(', ')
              return (
                <motion.button
                  id={`${listId}-row-${i}`}
                  key={m.key}
                  ref={m.key === p.selectedKey ? selectedRef : undefined}
                  // Padding isn't animated on the way in, so the measured 'auto' height is exact.
                  variants={rowVariants}
                  custom={instant}
                  initial={instant ? false : 'hidden'}
                  animate="shown"
                  exit="gone"
                  style={{ overflow: 'hidden' }}
                  role="option"
                  aria-selected={selected}
                  aria-label={accessibleName}
                  className={`row ${selected ? 'is-selected' : ''} ${m.seen ? '' : 'is-unread'}`}
                  onClick={(e) => p.onSelect(m.key, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })}
                  onDoubleClick={() => p.onOpen?.(m.key)}
                  onContextMenu={(e) => {
                    if (!p.onContextMenu) return
                    e.preventDefault()
                    if (!selected) p.onSelect(m.key)
                    p.onContextMenu(m.key, e.clientX, e.clientY)
                  }}
                >
                  <div className="row-gutter">
                    {!m.seen && <span className="unread-dot" aria-label="Unread" />}
                    {m.flagged && <Flag size={11} className="row-flag" fill="currentColor" aria-label="Flagged" />}
                  </div>
                  <div className="row-main">
                    <div className="row-top">
                      <span className="row-from">
                        {sender}
                        {count ? <span className="row-count">{count}</span> : null}
                        {isDraft && <span className="row-draft" aria-label="Draft">Draft</span>}
                      </span>
                      <span className="row-date">{dateLabel}</span>
                    </div>
                    <div className="row-subject">
                      <span className="row-subject-text">{m.subject}</span>
                      {p.labelSets && (
                        <LabelChips
                          labels={labelsFor(m, p.labelSets, p.hideLabel)}
                          compact={p.density === 'compact'}
                          max={p.density === 'compact' ? 4 : 2}
                          onOpen={p.onOpenLabel && ((l) => p.onOpenLabel!(m.accountId, l))}
                        />
                      )}
                      {m.hasAttachments ? <Paperclip size={11} className="row-clip" aria-label="Has attachment" /> : null}
                      {p.accountLabels && (
                        <span
                          className="row-account"
                          style={{ '--acct': accountColour(m.accountId) } as CSSProperties}
                          title={p.accountLabels[m.accountId]}
                          role="img"
                          aria-label={p.accountLabels[m.accountId]}
                        />
                      )}
                    </div>
                    {p.previewLines > 0 && <div className="row-preview">{m.preview}</div>}
                  </div>
                </motion.button>
              )
            })}
          </AnimatePresence>
        )}
        {p.hasMore && p.messages.length > 0 && !showSkeleton && (
          <button className="btn list-more" disabled={p.loading} onClick={p.onLoadMore}>
            {p.loading ? 'Loading…' : 'Load Older Messages'}
          </button>
        )}
      </div>
      {/* Always rendered with a fixed height, so status changes don't resize the list above it. */}
      <footer className={`list-status ${p.status?.busy ? '' : 'is-done'}`} role="status">
        {p.status && !showSkeleton && (
          <>
            {p.status.busy && <span className="spinner" />}
            {p.status.text}
          </>
        )}
      </footer>
    </section>
  )
}

const SKELETON_ROWS: [number, number, number][] = [
  [46, 88, 72],
  [34, 76, 90],
  [52, 92, 60],
  [40, 70, 84],
  [58, 84, 66],
  [36, 90, 78],
  [48, 74, 88],
  [42, 82, 62],
  [54, 78, 86],
  [38, 94, 70]
]

/** Placeholder rows with the same layout as real ones, shown while a different list loads. */
function ListSkeleton({ previewLines }: { previewLines: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading messages">
      {SKELETON_ROWS.map(([from, subject, preview], i) => (
        <div key={i} className="row skel-row" aria-hidden="true">
          <div className="row-gutter" />
          <div className="row-main">
            <div className="row-top">
              <span className="skel-line" style={{ width: `${from}%` }} />
              <span className="skel-line skel-date" />
            </div>
            <div className="skel-line" style={{ width: `${subject}%` }} />
            {previewLines > 0 && <div className="skel-line" style={{ width: `${preview}%` }} />}
          </div>
        </div>
      ))}
    </div>
  )
}
