import {
  Inbox,
  Folder,
  ChevronDown,
  Settings,
  Plus,
  TriangleAlert,
  Clock,
  Hourglass,
  Newspaper,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { DRAG_TYPE } from '../drag'
import type { Account, AccountLabels, LabelColour, MailboxInfo, SpecialUse } from '@shared/types'
import { FOLDER_ICONS } from '../folderIcons'
import { Collapse } from './Collapse'
import { ProblemActions } from './ProblemNote'
import { UI_KEYS, loadUi, parseCollapsed, saveUi } from '../uiState'

/**
 * What the list shows: every inbox, one folder, (keyword accounts) every message with a label, or the Magazine (every
 * account's Newsletters folder, as issues).
 */
export type Selection =
  | { kind: 'all-inboxes' }
  | { kind: 'magazine' }
  | { kind: 'mailbox'; accountId: string; path: string }
  | { kind: 'label'; accountId: string; id: string }

/** Mailboxes where an unread count is useful. */
const COUNTED = new Set<SpecialUse | null>(['inbox', 'junk', null])

interface Props {
  accounts: Account[]
  mailboxes: Record<string, MailboxInfo[]>
  /** accountId -> why its folders could not be loaded. */
  errors: Record<string, string>
  /** Offline: the list shows one Offline note, so the accounts show no errors of their own. */
  offline?: boolean
  /** Tries an account's server again. */
  onRetry: (accountId: string) => void
  /** Signs an account in again after the server refused it: the Google flow, or the account's settings. */
  onSignIn: (accountId: string) => void
  selection: Selection
  onSelect: (s: Selection) => void
  onOpenSettings: () => void
  onAddAccount: () => void
  /** Messages waiting for Schedule send; the Scheduled entry shows while there are any. */
  scheduledCount: number
  onOpenScheduled: () => void
  /** Sent messages waiting for a reply; the Waiting for entry shows while there are any. */
  waitingCount: number
  /** Those nobody answered in time; the entry's count. */
  nudgedCount: number
  onOpenWaiting: () => void
  /** Newsletter magazine is on: the Magazine entry shows (no count; it is read for interest). */
  magazine: boolean
  /** Right-click on a mailbox. */
  onMailboxMenu: (accountId: string, path: string, x: number, y: number) => void
  /** Right-click on the Inbox that gathers every account's. */
  onAllInboxesMenu: (x: number, y: number) => void
  /** Whether the messages being dragged can be dropped on this folder. */
  canDrop: (accountId: string, path: string) => boolean
  onDropMessages: (accountId: string, path: string) => void
  /** accountId -> labels: Gmail label folders get their colour, keyword accounts a Labels list. */
  labelSets?: Record<string, AccountLabels>
}

export function inboxPath(boxes: MailboxInfo[] | undefined): string {
  return boxes?.find((b) => b.specialUse === 'inbox')?.path ?? 'INBOX'
}

export function Sidebar(p: Props) {
  // Kept across restarts, like the pane widths.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => loadUi(UI_KEYS.sidebarCollapsed, parseCollapsed) ?? {})
  useEffect(() => saveUi(UI_KEYS.sidebarCollapsed, collapsed), [collapsed])
  const toggle = (k: string) => setCollapsed((c) => ({ ...c, [k]: !c[k] }))
  const enabled = p.accounts.filter((a) => a.enabled)

  const drop = (accountId: string, path: string) => ({
    accepts: () => p.canDrop(accountId, path),
    run: () => p.onDropMessages(accountId, path)
  })

  const isSel = (accountId: string, path: string) =>
    p.selection.kind === 'mailbox' &&
    p.selection.accountId === accountId &&
    p.selection.path === path

  const totalInbox = enabled.reduce((n, a) => {
    const box = p.mailboxes[a.id]?.find((b) => b.specialUse === 'inbox')
    return n + (box?.unseen ?? 0)
  }, 0)

  return (
    <aside className="sidebar">
      <div className="sidebar-drag">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 256 256" aria-hidden>
            <defs>
              <linearGradient id="brand-tile" x1="0" y1="0" x2="0.35" y2="1">
                <stop offset="0" stopColor="#52B4FF" />
                <stop offset="1" stopColor="#0A5BD3" />
              </linearGradient>
            </defs>
            <rect x="8" y="8" width="240" height="240" rx="56" fill="url(#brand-tile)" />
            <rect x="42" y="72" width="172" height="120" rx="16" fill="#fff" />
            <path
              d="M52 84l76 58 76-58"
              fill="none"
              stroke="#0A5BD3"
              strokeOpacity="0.6"
              strokeWidth="14"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="brand-name">Winmail</span>
        </div>
      </div>
      <nav className="sb-scroll">
        {enabled.length > 0 && (
          <Section title="Favourites" open={!collapsed.fav} onToggle={() => toggle('fav')}>
            <Item
              icon={Inbox}
              label="Inbox"
              count={totalInbox}
              selected={p.selection.kind === 'all-inboxes'}
              onClick={() => p.onSelect({ kind: 'all-inboxes' })}
              onContextMenu={p.onAllInboxesMenu}
              expander={
                enabled.length > 1
                  ? { open: !collapsed.inboxes, onToggle: () => toggle('inboxes') }
                  : undefined
              }
            />
            <Collapse open={enabled.length > 1 && !collapsed.inboxes}>
              {enabled.map((a) => {
                const path = inboxPath(p.mailboxes[a.id])
                const box = p.mailboxes[a.id]?.find((b) => b.path === path)
                return (
                  <Item
                    key={a.id}
                    icon={Inbox}
                    label={a.description}
                    depth={1}
                    count={box?.unseen}
                    selected={isSel(a.id, path)}
                    onClick={() => p.onSelect({ kind: 'mailbox', accountId: a.id, path })}
                    onContextMenu={(x, y) => p.onMailboxMenu(a.id, path, x, y)}
                    drop={drop(a.id, path)}
                  />
                )
              })}
            </Collapse>
            <Collapse open={p.magazine}>
              <Item
                icon={Newspaper}
                label="Magazine"
                title="Newsletters, one issue at a time"
                selected={p.selection.kind === 'magazine'}
                onClick={() => p.onSelect({ kind: 'magazine' })}
              />
            </Collapse>
            <Collapse open={p.scheduledCount > 0}>
              <Item icon={Clock} label="Scheduled" count={p.scheduledCount} selected={false} onClick={p.onOpenScheduled} />
            </Collapse>
            <Collapse open={p.waitingCount > 0}>
              <Item
                icon={Hourglass}
                label="Waiting for"
                count={p.nudgedCount}
                tone={p.nudgedCount ? 'nudge' : undefined}
                title={
                  p.nudgedCount
                    ? `${p.nudgedCount} with no reply yet, ${p.waitingCount} waiting in all`
                    : `${p.waitingCount} sent ${p.waitingCount === 1 ? 'message' : 'messages'} waiting for a reply`
                }
                selected={false}
                onClick={p.onOpenWaiting}
              />
            </Collapse>
          </Section>
        )}

        {enabled.map((a) => (
          <Section
            key={a.id}
            title={a.description}
            warning={p.offline ? undefined : p.errors[a.id]}
            onRetry={() => p.onRetry(a.id)}
            onSignIn={() => p.onSignIn(a.id)}
            open={!collapsed[a.id]}
            onToggle={() => toggle(a.id)}
          >
            {!p.mailboxes[a.id] && !p.errors[a.id] && <div className="sb-loading" role="status" aria-label="Loading folders">
                {[62, 48, 70, 54].map((w, i) => (
                  <span key={i} className="skel-line" style={{ width: `${w}%` }} />
                ))}
              </div>}
            {p.mailboxes[a.id]?.map((b) => {
              const set = p.labelSets?.[a.id]
              const colour = !b.specialUse && set?.support === 'gmail' ? set.labels.find((l) => l.id === b.path)?.colour : undefined
              return (
              <Item
                key={b.path}
                icon={b.specialUse ? FOLDER_ICONS[b.specialUse] : Folder}
                dot={colour}
                label={b.name}
                depth={b.depth}
                count={COUNTED.has(b.specialUse) ? b.unseen : 0}
                selected={isSel(a.id, b.path)}
                onClick={() => p.onSelect({ kind: 'mailbox', accountId: a.id, path: b.path })}
                onContextMenu={(x, y) => p.onMailboxMenu(a.id, b.path, x, y)}
                drop={drop(a.id, b.path)}
              />
              )
            })}
            {p.labelSets?.[a.id]?.support === 'keywords' && p.labelSets[a.id]!.labels.length > 0 && (
              <>
                <div className="sb-subhead">Labels</div>
                {p.labelSets[a.id]!.labels.map((l) => (
                  <Item
                    key={`label:${l.id}`}
                    icon={Folder}
                    dot={l.colour}
                    label={l.name}
                    selected={p.selection.kind === 'label' && p.selection.accountId === a.id && p.selection.id === l.id}
                    onClick={() => p.onSelect({ kind: 'label', accountId: a.id, id: l.id })}
                  />
                ))}
              </>
            )}
          </Section>
        ))}
      </nav>
      <div className="sb-footer">
        <button className="sb-footer-btn" title="Add Account" onClick={p.onAddAccount}>
          <Plus size={16} />
        </button>
        <button className="sb-footer-btn" title="Settings (Ctrl+,)" onClick={p.onOpenSettings}>
          <Settings size={16} />
        </button>
      </div>
    </aside>
  )
}

function Item(props: {
  icon: LucideIcon
  /** A label colour: a coloured tag dot replaces the icon. */
  dot?: LabelColour
  label: string
  count?: number
  /** Colours the count, e.g. nudges in Waiting for. */
  tone?: 'nudge'
  title?: string
  depth?: number
  selected: boolean
  onClick: () => void
  expander?: { open: boolean; onToggle: () => void }
  onContextMenu?: (x: number, y: number) => void
  /** Takes dragged messages. */
  drop?: { accepts: () => boolean; run: () => void }
}) {
  const Icon = props.icon
  const [over, setOver] = useState(false)
  const accept = (e: DragEvent) => {
    if (!props.drop || !e.dataTransfer.types.includes(DRAG_TYPE) || !props.drop.accepts()) return false
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    return true
  }
  return (
    <button
      className={`sb-item ${props.selected ? 'is-selected' : ''} ${over ? 'is-drop' : ''}`}
      onDragEnter={(e) => accept(e) && setOver(true)}
      onDragOver={(e) => accept(e) && setOver(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false)
        if (accept(e)) props.drop!.run()
      }}
      style={{ paddingLeft: 8 + (props.depth ?? 0) * 16 }}
      title={props.title}
      onClick={props.onClick}
      onContextMenu={(e) => {
        if (!props.onContextMenu) return
        e.preventDefault()
        props.onContextMenu(e.clientX, e.clientY)
      }}
    >
      {props.dot ? (
        <span className="sb-icon sb-label-icon" aria-hidden>
          <span className={`label-dot lc-${props.dot}`} />
        </span>
      ) : (
        <Icon size={16} strokeWidth={1.8} className="sb-icon" />
      )}
      <span className="sb-label">{props.label}</span>
      {/* Keyed by the number so it ticks when new mail arrives or a message is read. */}
      {props.count ? (
        <span key={props.count} className={`sb-count${props.tone ? ` is-${props.tone}` : ''}`}>
          {props.count}
        </span>
      ) : null}
      {props.expander && (
        <span
          className="sb-expander"
          role="button"
          aria-label={props.expander.open ? 'Collapse' : 'Expand'}
          onClick={(e) => {
            e.stopPropagation()
            props.expander!.onToggle()
          }}
        >
          <ChevronDown
            size={12}
            className="sb-expander-chevron"
            style={{ transform: props.expander.open ? 'none' : 'rotate(-90deg)' }}
          />
        </span>
      )}
    </button>
  )
}

function Section(props: {
  title: string
  open: boolean
  warning?: string
  onRetry?: () => void
  onSignIn?: () => void
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="sb-section">
      <button className="sb-section-title" onClick={props.onToggle}>
        <span className="sb-section-name">
          {props.title}
          {props.warning && (
            <span title={props.warning} className="sb-warning">
              <TriangleAlert size={12} />
            </span>
          )}
        </span>
        <ChevronDown
          size={12}
          className="sb-chevron"
          style={{ transform: props.open ? 'none' : 'rotate(-90deg)' }}
        />
      </button>
      <Collapse open={props.open}>
        {props.children}
        {props.warning && (
          <div className="sb-error" role="alert">
            {props.warning}
            {props.onRetry && <ProblemActions message={props.warning} onRetry={props.onRetry} onSignIn={props.onSignIn} />}
          </div>
        )}
      </Collapse>
    </div>
  )
}
