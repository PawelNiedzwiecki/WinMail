import type { Account, AccountLabels, MailboxInfo } from '@shared/types'
import type { Selection } from './components/Sidebar'

/**
 * Small bits of window state kept across restarts in localStorage, like the pane widths (Resizer): the last
 * folder, collapsed sidebar sections, the Unread filter and the last Settings page. Storage may be unavailable;
 * then nothing is remembered.
 */
export const UI_KEYS = {
  selection: 'winmail.selection',
  sidebarCollapsed: 'winmail.sidebarCollapsed',
  unreadOnly: 'winmail.unreadOnly',
  settingsTab: 'winmail.settingsTab'
} as const

export function loadUi<T>(key: string, parse: (v: unknown) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? null : parse(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveUi(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable */
  }
}

/** A saved sidebar selection, or null when it is not one. */
export function parseSelection(v: unknown): Selection | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.kind === 'all-inboxes' || o.kind === 'magazine') return { kind: o.kind }
  if (typeof o.accountId !== 'string' || !o.accountId) return null
  if (o.kind === 'mailbox' && typeof o.path === 'string' && o.path) return { kind: 'mailbox', accountId: o.accountId, path: o.path }
  if (o.kind === 'label' && typeof o.id === 'string' && o.id) return { kind: 'label', accountId: o.accountId, id: o.id }
  return null
}

/** Section id -> collapsed, keeping only true/false values. */
export function parseCollapsed(v: unknown): Record<string, boolean> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, b]) => typeof b === 'boolean')) as Record<string, boolean>
}

export const parseBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

export const parseChoice =
  <T extends string>(allowed: readonly T[]) =>
  (v: unknown): T | null =>
    allowed.includes(v as T) ? (v as T) : null

/**
 * Whether a remembered selection can still be shown: its account is there and on, and its folder or label is in
 * what is known of the account (an account whose folders or labels are not known yet gets the benefit of the doubt).
 */
export function selectionExists(
  sel: Selection,
  accounts: Account[],
  mailboxes: Record<string, MailboxInfo[] | undefined>,
  labelSets: Record<string, AccountLabels | undefined> = {}
): boolean {
  if (sel.kind === 'all-inboxes' || sel.kind === 'magazine') return true
  if (!accounts.some((a) => a.id === sel.accountId && a.enabled)) return false
  if (sel.kind === 'mailbox') {
    const boxes = mailboxes[sel.accountId]
    return !boxes || boxes.some((b) => b.path === sel.path)
  }
  const labels = labelSets[sel.accountId]
  return !labels || labels.labels.some((l) => l.id === sel.id)
}
