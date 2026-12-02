import {
  AppWindow,
  AtSign,
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageIcon,
  Inbox,
  Keyboard,
  MailOpen,
  MessagesSquare,
  RefreshCw,
  HardDrive,
  Monitor,
  Moon,
  Newspaper,
  Palette,
  PenLine,
  Plus,
  Power,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  X,
  type LucideIcon
} from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useModalDialog } from '../useModalDialog'
import { Backdrop, panelExit, useModalEscape } from './Backdrop'
import type { Account, AccountLabels, Appearance, ComposeFormat, ContactsStatus, ListDensity, MarkReadMode, MessageAppearance, Settings } from '@shared/types'
import { CONTENT_FEATURES, CONTENT_FEATURE_IDS } from '@shared/contentFeatures'
import { getProvider } from '@shared/providers'
import { api } from '../api'
import { formatSize } from '../format'
import { Row, ServerFields } from './forms'
import { ProviderLogo } from './ProviderLogo'
import { Select } from './Select'
import { Group, Item, KeyRow, Segmented, Switch } from './settings/controls'
import { NotificationsPage } from './settings/NotificationsPage'
import { LabelsPage } from './settings/LabelsPage'
import { DeliveryPage } from './settings/DeliveryPage'
import { MagazinePage } from './settings/MagazinePage'
import { GoogleSignInGroup } from './settings/GoogleSignInGroup'
import { TemplatesGroup } from './settings/TemplatesGroup'

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'notifications'
  | 'delivery'
  | 'magazine'
  | 'composing'
  | 'labels'
  | 'shortcuts'
  | 'ai'
  | 'accounts'

interface Props {
  tab: SettingsTab
  /** Accounts opens on this account's servers, e.g. from "Sign in again" on an error. */
  accountId?: string | null
  accounts: Account[]
  settings: Settings
  onTab: (t: SettingsTab) => void
  onClose: () => void
  onAddAccount: () => void
  onAccountsChanged: () => void
  onSettings: (s: Settings) => void
  labelSets: Record<string, AccountLabels>
  onLabelsChanged: (accountId: string) => Promise<void> | void
  /** Opens the Unsubscribe audit dialog. */
  onOpenAudit: () => void
}

interface PageDef {
  id: SettingsTab
  label: string
  icon: LucideIcon
  /** Colour of the icon tile in the navigation. */
  tile: string
  /** Extra words the search matches besides the label. */
  keywords: string
}

const PAGE_DEFS: Record<SettingsTab, PageDef> = {
  general: { id: 'general', label: 'General', icon: SlidersHorizontal, tile: '#6e6e73', keywords: 'check new mail inbox conversation categories delete bin mark read unread privacy remote images content senders domains storage cache' },
  delivery: { id: 'delivery', label: 'Delivery', icon: Clock, tile: '#0a84ff', keywords: 'batched brief vip hold times' },
  notifications: { id: 'notifications', label: 'Notifications', icon: Bell, tile: '#e5484d', keywords: 'alerts sound quiet hours' },
  labels: { id: 'labels', label: 'Labels', icon: Tag, tile: '#ef6c1a', keywords: 'tags colours folders' },
  magazine: { id: 'magazine', label: 'Magazine', icon: Newspaper, tile: '#8e4ec6', keywords: 'newsletters issues unsubscribe' },
  composing: { id: 'composing', label: 'Composing', icon: PenLine, tile: '#12a594', keywords: 'undo send format signature write' },
  shortcuts: { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard, tile: '#2f6fea', keywords: 'keys keyboard gmail' },
  appearance: { id: 'appearance', label: 'Appearance', icon: Palette, tile: '#2f9e57', keywords: 'theme dark light density motion animations' },
  ai: { id: 'ai', label: 'Claude', icon: Sparkles, tile: '#d6409f', keywords: 'api key anthropic ai summarise' },
  accounts: { id: 'accounts', label: 'Accounts', icon: AtSign, tile: '#0a84ff', keywords: 'add email servers imap smtp signature' }
}

export const SETTINGS_TABS = Object.keys(PAGE_DEFS) as SettingsTab[]

const NAV_GROUPS: { title: string; ids: SettingsTab[] }[] = [
  { title: 'Mail', ids: ['general', 'delivery', 'notifications', 'labels'] },
  { title: 'Reading and writing', ids: ['magazine', 'composing', 'shortcuts'] },
  { title: 'App', ids: ['appearance', 'ai'] }
]

export function SettingsWindow(p: Props) {
  useModalEscape(p.onClose)
  const [query, setQuery] = useState('')
  const page = PAGE_DEFS[p.tab] ?? PAGE_DEFS.general
  const q = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        title: g.title,
        items: g.ids.map((id) => PAGE_DEFS[id]).filter((x) => !q || `${x.label} ${x.keywords}`.toLowerCase().includes(q))
      })).filter((g) => g.items.length > 0),
    [q]
  )
  const showAccounts = !q || `${PAGE_DEFS.accounts.label} ${PAGE_DEFS.accounts.keywords}`.toLowerCase().includes(q)
  const initials = (p.accounts[0]?.name || p.accounts[0]?.description || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalDialog(dialogRef)
  return (
    <Backdrop onMouseDown={p.onClose}>
      <motion.div
        ref={dialogRef}
        {...panelExit}
        className="st-window"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <nav className="st-nav" aria-label="Settings sections">
          <label className="st-search">
            <Search size={14} strokeWidth={2} aria-hidden />
            <input
              type="search"
              aria-label="Search settings"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
            />
          </label>
          {showAccounts && (
            <button
              className={`st-profile${page.id === 'accounts' ? ' is-active' : ''}`}
              aria-current={page.id === 'accounts' ? 'page' : undefined}
              onClick={() => p.onTab('accounts')}
            >
              <span className="st-avatar" aria-hidden>
                {initials || <AtSign size={16} strokeWidth={2} />}
              </span>
              <span className="st-profile-text">
                <span className="st-profile-title">Accounts</span>
                <span className="st-profile-sub">Add and manage mail accounts</span>
              </span>
            </button>
          )}
          {groups.map((g) => (
            <div key={g.title} className="st-nav-group" role="group" aria-label={g.title}>
              <div className="st-nav-heading">{g.title}</div>
              {g.items.map((x) => (
                <button
                  key={x.id}
                  className={`st-nav-item${x.id === page.id ? ' is-active' : ''}`}
                  aria-current={x.id === page.id ? 'page' : undefined}
                  onClick={() => p.onTab(x.id)}
                >
                  <span className="st-nav-tile" style={{ background: x.tile }}>
                    <x.icon size={13} strokeWidth={2.2} />
                  </span>
                  {x.label}
                </button>
              ))}
            </div>
          ))}
          {!showAccounts && groups.length === 0 && <div className="st-nav-empty">No settings match “{query.trim()}”.</div>}
        </nav>
        <section className="st-main">
          <header className="st-head">
            <h2>{page.label}</h2>
            <button className="tb-btn" title="Close (Esc)" aria-label="Close settings" onClick={p.onClose}>
              <X size={16} />
            </button>
          </header>
          <div className="st-scroll">
            {page.id === 'general' && <GeneralPage settings={p.settings} onChange={p.onSettings} />}
            {page.id === 'appearance' && <AppearancePage settings={p.settings} onChange={p.onSettings} />}
            {page.id === 'notifications' && (
              <NotificationsPage settings={p.settings} accounts={p.accounts} onChange={p.onSettings} />
            )}
            {page.id === 'delivery' && <DeliveryPage settings={p.settings} accounts={p.accounts} onChange={p.onSettings} />}
            {page.id === 'magazine' && <MagazinePage settings={p.settings} onChange={p.onSettings} onOpenAudit={p.onOpenAudit} />}
            {page.id === 'composing' && (
              <ComposingPage settings={p.settings} accounts={p.accounts} onChange={p.onSettings} onAccounts={() => p.onTab('accounts')} />
            )}
            {page.id === 'labels' && (
              <LabelsPage accounts={p.accounts} labelSets={p.labelSets} onChanged={p.onLabelsChanged} />
            )}
            {page.id === 'shortcuts' && <ShortcutsPage settings={p.settings} onChange={p.onSettings} />}
            {page.id === 'ai' && <AiPage settings={p.settings} onChange={p.onSettings} />}
            {page.id === 'accounts' && (
              <AccountsPane
                key={p.accountId ?? ''}
                accounts={p.accounts}
                initialId={p.accountId ?? null}
                onAdd={p.onAddAccount}
                onChanged={p.onAccountsChanged}
              />
            )}
          </div>
        </section>
      </motion.div>
    </Backdrop>
  )
}

interface PageProps {
  settings: Settings
  onChange: (s: Settings) => void
}

function GeneralPage({ settings, onChange }: PageProps) {
  return (
    <>
      <Group title="New mail">
        <Item icon={RefreshCw} title="Check for new messages" description="How often WinMail looks for mail.">
          <Select
            aria-label="Check for new messages"
            value={String(settings.checkIntervalMin)}
            onChange={(v) => onChange({ ...settings, checkIntervalMin: Number(v) })}
            options={[
              { value: '1', label: 'Every minute' },
              { value: '5', label: 'Every 5 minutes' },
              { value: '15', label: 'Every 15 minutes' },
              { value: '30', label: 'Every 30 minutes' },
              { value: '60', label: 'Every hour' },
              { value: '0', label: 'Manually' }
            ]}
          />
        </Item>
      </Group>

      {/* The tray and sign-in start are Windows features; mock mode shows them for checking the page. */}
      {(api.platform === 'win32' || api.platform === 'browser') && (
        <Group title="Running in the background">
          <Item
            icon={AppWindow}
            title="Keep WinMail running when the window is closed"
            description="WinMail stays in the notification area, so new mail, Waiting for nudges, scheduled sends and Deliveries carry on. Quit from its icon's menu."
          >
            <Switch
              label="Keep WinMail running when the window is closed"
              checked={settings.keepRunning}
              onChange={(keepRunning) => onChange({ ...settings, keepRunning })}
            />
          </Item>
          <Item
            icon={Power}
            title="Start with Windows"
            description={
              settings.keepRunning
                ? 'Starts minimised to the notification area when you sign in.'
                : 'Opens WinMail when you sign in.'
            }
          >
            <Switch
              label="Start WinMail with Windows"
              checked={settings.startWithWindows}
              onChange={(startWithWindows) => onChange({ ...settings, startWithWindows })}
            />
          </Item>
        </Group>
      )}

      <Group title="Inbox">
        <Item icon={MessagesSquare} title="Group by conversation" description="Show replies together under one entry.">
          <Switch
            label="Group messages by conversation"
            checked={settings.conversations}
            onChange={(conversations) => onChange({ ...settings, conversations })}
          />
        </Item>
        <Item
          icon={Inbox}
          title="Inbox categories"
          description="Primary, Social, Promotions and more. Non-Google accounts are sorted by WinMail and may be wrong."
        >
          <Switch
            label="Show inbox categories"
            checked={settings.inboxCategories}
            onChange={(inboxCategories) => onChange({ ...settings, inboxCategories })}
          />
        </Item>
        <Item icon={Trash2} title="Confirm before deleting" description="Ask before moving messages to the Bin. Deleting from the Bin, which can’t be undone, always asks.">
          <Switch
            label="Confirm before deleting"
            checked={settings.confirmDelete}
            onChange={(confirmDelete) => onChange({ ...settings, confirmDelete })}
          />
        </Item>
      </Group>

      <Group title="Reading">
        <Item
          icon={MailOpen}
          title="Mark as read"
          description="When a message you open is marked read. Moving on before then leaves it unread."
        >
          <Select
            aria-label="Mark as read"
            value={settings.markRead}
            onChange={(markRead: MarkReadMode) => onChange({ ...settings, markRead })}
            options={[
              { value: 'shown', label: 'When shown' },
              { value: 'delay', label: 'After 2 seconds' },
              { value: 'manual', label: 'Only by hand' }
            ]}
          />
        </Item>
      </Group>

      <Group title="Privacy">
        <Item
          icon={ImageIcon}
          title="Load remote images"
          description="Senders can see when and where you opened a message. You can still load them per message, or always for a sender or domain."
        >
          <Switch
            label="Load remote content in messages"
            checked={settings.loadRemoteContent}
            onChange={(loadRemoteContent) => onChange({ ...settings, loadRemoteContent })}
          />
        </Item>
        <Item
          icon={ShieldCheck}
          title="Always load from"
          description="Senders and domains you chose with Always on a message's remote content notice. Known tracking pixels are still removed."
          stack
        >
          <div className="dl-vips">
            {settings.remoteContentAllowed.length === 0 && <div className="dl-empty">None yet.</div>}
            {settings.remoteContentAllowed.map((entry) => (
              <span key={entry} className="dl-vip" title={entry}>
                <span className="dl-vip-name">{entry}</span>
                <button
                  type="button"
                  className="dl-vip-remove"
                  aria-label={`Remove ${entry}`}
                  onClick={() => onChange({ ...settings, remoteContentAllowed: settings.remoteContentAllowed.filter((x) => x !== entry) })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </Item>
      </Group>

      <StorageGroup />
    </>
  )
}

/** The copy of your mail kept on this PC so folders and opened messages show at once and work offline. */
function StorageGroup() {
  const [size, setSize] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api.cacheSize().then(setSize, () => setSize(null))
  }, [])
  const clear = async () => {
    setError(null)
    try {
      await api.clearCache()
      setSize(await api.cacheSize())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Group title="Storage">
      <Item
        icon={HardDrive}
        title={size === null ? 'Mail saved on this PC' : `Mail saved on this PC: ${formatSize(size)}`}
        description={
          error ??
          'Folders you have opened and the messages you have read, so they show at once and can be read offline. It is not encrypted; Windows account protection applies, as for your contacts. Clearing it only means everything is downloaded again as you use it.'
        }
      >
        <button className="btn" onClick={() => void clear()}>
          Clear
        </button>
      </Item>
    </Group>
  )
}

function AppearancePage({ settings, onChange }: PageProps) {
  return (
    <>
      <Group title="Theme">
        <Item title="App theme" description="Choose how WinMail looks.">
          <Segmented<Appearance>
            label="Theme"
            value={settings.appearance}
            onChange={(appearance) => onChange({ ...settings, appearance })}
            options={[
              { value: 'system', label: 'System', icon: <Monitor size={14} /> },
              { value: 'light', label: 'Light', icon: <Sun size={14} /> },
              { value: 'dark', label: 'Dark', icon: <Moon size={14} /> }
            ]}
          />
        </Item>
        <Item title="Message content" description="Dark inverts message colours; photos stay as they are.">
          <Segmented<MessageAppearance>
            label="Message content"
            value={settings.messageAppearance}
            onChange={(messageAppearance) => onChange({ ...settings, messageAppearance })}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'app', label: 'Same as app' }
            ]}
          />
        </Item>
      </Group>

      <Group title="Message list">
        <Item title="Layout" description="Compact is one line per message; Comfortable adds a preview.">
          <Segmented<ListDensity>
            label="List layout"
            value={settings.listDensity}
            onChange={(listDensity) => onChange({ ...settings, listDensity })}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'comfortable', label: 'Comfortable' }
            ]}
          />
        </Item>
        {settings.listDensity === 'comfortable' && (
          <Item
            title="Sender avatars"
            description="Show the sender's initials on each message. In All Inboxes the account mark sits on the avatar; without avatars it sits beside the unread dot."
          >
            <Switch
              label="Sender avatars"
              checked={settings.listAvatars}
              onChange={(listAvatars) => onChange({ ...settings, listAvatars })}
            />
          </Item>
        )}
        {settings.listDensity === 'comfortable' && (
          <Item title="Preview length" description="Lines of text shown under the title.">
            <Select
              aria-label="Preview length"
              value={String(settings.listPreviewLines || 2)}
              onChange={(v) => onChange({ ...settings, listPreviewLines: Number(v) as Settings['listPreviewLines'] })}
              options={[
                { value: '1', label: '1 line' },
                { value: '2', label: '2 lines' },
                { value: '3', label: '3 lines' }
              ]}
            />
          </Item>
        )}
      </Group>

      <Group title="Motion">
        <Item title="Reduce animations" description="Skip movement and fades. Also follows Windows' animation setting.">
          <Switch
            label="Reduce animations"
            checked={settings.reduceMotion}
            onChange={(reduceMotion) => onChange({ ...settings, reduceMotion })}
          />
        </Item>
      </Group>
    </>
  )
}

function ComposingPage({ settings, accounts, onChange, onAccounts }: PageProps & { accounts: Account[]; onAccounts: () => void }) {
  return (
    <>
      <Group title="Sending">
        <Item title="Send new mail from" description="Used when you start a message from All Inboxes or another shared view.">
          <Select
            aria-label="Send new mail from"
            value={settings.defaultAccountId ?? ''}
            onChange={(defaultAccountId) => onChange({ ...settings, defaultAccountId })}
            options={[
              { value: '', label: 'First enabled account' },
              ...accounts.filter((a) => a.enabled).map((a) => ({ value: a.id, label: `${a.name || a.description} <${a.email}>` }))
            ]}
          />
        </Item>
        <Item title="Undo send" description="A sent message waits this long, so you can still take it back.">
          <Select
            aria-label="Undo send"
            value={String(settings.undoSendSec)}
            onChange={(v) => onChange({ ...settings, undoSendSec: Number(v) })}
            options={[
              { value: '0', label: 'Off' },
              { value: '5', label: '5 seconds' },
              { value: '10', label: '10 seconds' },
              { value: '20', label: '20 seconds' },
              { value: '30', label: '30 seconds' }
            ]}
          />
        </Item>
      </Group>

      <Group title="Writing">
        <Item
          title="Default format"
          description="New messages start in this mode. You can switch a single message to plain text from its ⋮ menu."
        >
          <Segmented<ComposeFormat>
            label="Default format"
            value={settings.composeFormat}
            onChange={(composeFormat) => onChange({ ...settings, composeFormat })}
            options={[
              { value: 'rich', label: 'Rich text' },
              { value: 'plain', label: 'Plain text' }
            ]}
          />
        </Item>
        <Item title="Signatures" description="Each account has its own signature.">
          <button className="btn" onClick={onAccounts}>
            Edit in Accounts
          </button>
        </Item>
      </Group>

      <TemplatesGroup templates={settings.templates} />
    </>
  )
}

function ShortcutsPage({ settings, onChange }: PageProps) {
  const on = settings.gmailShortcuts
  return (
    <>
      <Group title="Single-key shortcuts">
        <Item title="Gmail-style shortcuts" description="Press one key in the message list, as in Gmail.">
          <Switch
            label="Gmail-style single-key shortcuts"
            checked={on}
            onChange={(gmailShortcuts) => onChange({ ...settings, gmailShortcuts })}
          />
        </Item>
        <div className={on ? '' : 'st-dim'} aria-disabled={!on}>
          <KeyRow keys={[['j'], ['k']]} action="Next / previous message" />
          <KeyRow keys={[['e']]} action="Archive" />
          <KeyRow keys={[['#']]} action="Delete" />
          <KeyRow keys={[['!']]} action="Move to Junk" />
          <KeyRow keys={[['r'], ['a'], ['f']]} action="Reply / Reply all / Forward" />
          <KeyRow keys={[['s']]} action="Flag" />
          <KeyRow keys={[['Shift', 'I'], ['Shift', 'U']]} action="Mark as read / unread" />
          <KeyRow keys={[['x']]} action="Select" />
          <KeyRow keys={[['b']]} action="Snooze" />
          <KeyRow keys={[['v']]} action="Move to…" />
          <KeyRow keys={[['l']]} action="Labels…" />
          <KeyRow keys={[['z']]} action="Undo" />
          <KeyRow keys={[['c']]} action="New message" />
          <KeyRow keys={[['/']]} action="Search" />
        </div>
      </Group>

      <Group title="Message list and reading">
        <KeyRow keys={[['↑'], ['↓']]} action="Previous / next message" />
        <KeyRow keys={[['Shift', '↑'], ['Shift', '↓']]} action="Extend selection" />
        <KeyRow keys={[['PageUp'], ['PageDown']]} action="Previous / next page" />
        <KeyRow keys={[['Home'], ['End']]} action="First / last message" />
        <KeyRow keys={[['Enter']]} action="Open message in a window" />
        <KeyRow keys={[['Space'], ['Shift', 'Space']]} action="Scroll message down / up" />
        <KeyRow keys={[['Ctrl', 'A']]} action="Select all messages" />
        <KeyRow keys={[['Esc']]} action="Clear selection or search" />
        <KeyRow keys={[['Backspace']]} action="Archive" />
        <KeyRow keys={[['Del']]} action="Delete" />
        <KeyRow keys={[['Ins']]} action="Flag / unflag" />
        <KeyRow keys={[['Ctrl', 'Q'], ['Ctrl', 'U']]} action="Mark as read / unread" />
        <KeyRow keys={[['Ctrl', 'Z']]} action="Undo" />
      </Group>

      <Group title="Always available">
        <KeyRow keys={[['Ctrl', 'N']]} action="New message" />
        <KeyRow keys={[['Ctrl', 'R'], ['Ctrl', 'Shift', 'R'], ['Ctrl', 'Shift', 'F']]} action="Reply / Reply all / Forward" />
        <KeyRow keys={[['Ctrl', 'F']]} action="Search" />
        <KeyRow keys={[['F5']]} action="Get new mail" />
        <KeyRow keys={[['?'], ['F1']]} action="Keyboard shortcuts" />
        <KeyRow keys={[['Ctrl', ',']]} action="Settings" />
        <KeyRow keys={[['Ctrl', '.']]} action="Next open message" />
        <KeyRow keys={[['Ctrl', 'Enter']]} action="Send" />
        <KeyRow keys={[['Ctrl', 'Shift', 'Enter']]} action="Send and archive (reply)" />
        <KeyRow keys={[['Ctrl', 'S']]} action="Save draft" />
        <KeyRow keys={[['Esc'], ['Ctrl', 'W']]} action="Save and close a message" />
        <KeyRow keys={[['Ctrl', 'Shift', 'D']]} action="Discard draft" />
        <KeyRow keys={[['Ctrl', 'K']]} action="Insert link" />
      </Group>
    </>
  )
}

/**
 * The Claude API key (stored encrypted, never shown again) and one Content opt-in per feature that sends message
 * content (ADR 0001). The switches come from `CONTENT_FEATURES`, so a newly declared feature appears here by itself.
 */
function AiPage({ settings, onChange }: PageProps) {
  const [saved, setSaved] = useState<boolean | null>(null)
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api.aiAvailable().then(setSaved, () => setSaved(false))
  }, [])
  const save = async (value: string | null) => {
    setError(null)
    try {
      await api.setAiKey(value)
      setSaved(!!value)
      setKey('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  // Not inside a <label>: a label would pass clicks on the text to the Remove button.
  return (
    <>
      <Group title="Anthropic API key">
        <Item
          stack
          title={saved ? 'API key saved' : 'Use Claude in WinMail'}
          description="Use Claude with your own Anthropic API key. The key alone sends no mail: each feature that sends message content has its own switch below. AI search sends only your question. The key is stored encrypted on this PC and is never shown again."
        >
          {saved ? (
            <button className="btn" onClick={() => save(null)}>
              Remove key
            </button>
          ) : (
            <span className="st-key-form">
              <input
                type="password"
                className="st-input"
                placeholder="sk-ant-…"
                aria-label="Anthropic API key"
                value={key}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setKey(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && key.trim() && save(key)}
              />
              <button className="btn btn-primary" disabled={!key.trim()} onClick={() => save(key)}>
                Save
              </button>
            </span>
          )}
          {error && <div className="form-error">{error}</div>}
        </Item>
      </Group>
      <Group title="Send message content to Claude">
        {CONTENT_FEATURE_IDS.map((id) => (
          <Item
            key={id}
            title={CONTENT_FEATURES[id].title}
            description={`${CONTENT_FEATURES[id].sends} ${CONTENT_FEATURES[id].when}${saved === false ? ' Needs an API key above.' : ''}`}
          >
            <Switch
              label={`Let ${CONTENT_FEATURES[id].title} send message content to Claude`}
              checked={settings.contentOptIns[id]}
              onChange={(on) => onChange({ ...settings, contentOptIns: { ...settings.contentOptIns, [id]: on } })}
            />
          </Item>
        ))}
      </Group>
    </>
  )
}

function AccountsPane({
  accounts,
  initialId,
  onAdd,
  onChanged
}: {
  accounts: Account[]
  /** Opens on this account's servers. */
  initialId: string | null
  onAdd: () => void
  onChanged: () => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initialId)
  const selected = accounts.find((a) => a.id === selectedId) ?? null

  if (selected) {
    return (
      <AccountDetail
        key={selected.id}
        account={selected}
        initialTab={selected.id === initialId ? 'server' : 'info'}
        onBack={() => setSelectedId(null)}
        onChanged={onChanged}
        onRemoved={() => {
          setSelectedId(null)
          onChanged()
        }}
      />
    )
  }

  return (
    <div className="acct-page">
      <div className="acct-intro">
        <p>Mail accounts WinMail checks and sends from. Select one to edit its details, signature and servers.</p>
        <button className="btn btn-primary acct-add" onClick={onAdd}>
          <Plus size={14} strokeWidth={2.2} />
          Add account
        </button>
      </div>
      {accounts.length === 0 ? (
        <div className="acct-empty">
          <AtSign size={22} strokeWidth={1.6} />
          <p>No accounts yet. Add one to start using WinMail.</p>
        </div>
      ) : (
        <div className="st-card acct-cards">
          {accounts.map((a) => (
            <button key={a.id} className="acct-card" onClick={() => setSelectedId(a.id)}>
              <ProviderLogo id={a.provider} />
              <span className="acct-text">
                <span className="acct-name">{a.description}</span>
                <span className="acct-sub">{a.email}</span>
              </span>
              <span className={`acct-chip${a.enabled ? ' is-on' : ''}`}>{a.enabled ? 'Active' : 'Paused'}</span>
              <ChevronRight size={16} className="acct-chevron" />
            </button>
          ))}
        </div>
      )}
      <GoogleSignInGroup />
    </div>
  )
}

function AccountDetail({
  account,
  initialTab,
  onBack,
  onChanged,
  onRemoved
}: {
  account: Account
  initialTab: 'info' | 'server'
  onBack: () => void
  onChanged: () => void
  onRemoved: () => void
}) {
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removing, setRemoving] = useState(false)

  const remove = async () => {
    setRemoving(true)
    try {
      await api.removeAccount(account.id)
      onRemoved()
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="st-acct-detail">
      <div className="acct-head">
        <button className="acct-back" onClick={onBack}>
          <ChevronLeft size={16} />
          Accounts
        </button>
        <div className="acct-id">
          <ProviderLogo id={account.provider} />
          <span className="acct-text">
            <span className="acct-name">{account.description}</span>
            <span className="acct-sub">{account.email}</span>
          </span>
        </div>
      </div>

      <AccountEditor
        account={account}
        initialTab={initialTab}
        onSaved={onChanged}
        footer={
          <Group title="Remove">
            <Item
              title="Remove this account"
              description={
                confirmRemove
                  ? `Remove “${account.description}” from WinMail? Messages stay on the server.`
                  : 'Stops WinMail using this account. Messages stay on the server.'
              }
            >
              {confirmRemove ? (
                <>
                  <button className="btn" disabled={removing} onClick={() => setConfirmRemove(false)}>
                    Cancel
                  </button>
                  <button className="btn btn-danger" disabled={removing} onClick={remove}>
                    Remove
                  </button>
                </>
              ) : (
                <button className="btn btn-quiet-danger" onClick={() => setConfirmRemove(true)}>
                  Remove…
                </button>
              )}
            </Item>
          </Group>
        }
      />
    </div>
  )
}

function ContactsRow({ accountId }: { accountId: string }) {
  const [status, setStatus] = useState<ContactsStatus | null>(null)

  useEffect(() => {
    let live = true
    const load = () => api.contactsStatus(accountId).then((s) => live && setStatus(s))
    load()
    const off = api.onContactsChanged((id) => id === accountId && load())
    return () => {
      live = false
      off()
    }
  }, [accountId])

  if (!status) return null
  const parts = [status.source && `${status.saved} from ${status.source}`, `${status.fromMail} from your mail`].filter(Boolean)
  return (
    <Row label="Contacts:" hint={status.error ?? undefined}>
      <span className="form-static">{status.loading ? 'Loading…' : parts.join(', ')}</span>
    </Row>
  )
}

function AccountEditor({
  account,
  initialTab = 'info',
  onSaved,
  footer
}: {
  account: Account
  initialTab?: 'info' | 'server'
  onSaved: () => void
  footer?: ReactNode
}) {
  const [tab, setTab] = useState<'info' | 'server'>(initialTab)
  const [draft, setDraft] = useState(account)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const oauth = account.auth === 'oauth'

  const googleSignIn = async () => {
    setSigningIn(true)
    setError(null)
    try {
      const acc = await api.reauthGoogleAccount(account.id)
      setDraft(acc)
      setPassword('')
      setSaved(true)
      onSaved()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/cancelled/.test(msg)) setError(msg)
    } finally {
      setSigningIn(false)
    }
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(account) || password.length > 0
  const serverChanged =
    password.length > 0 ||
    draft.username !== account.username ||
    JSON.stringify([draft.imap, draft.smtp]) !== JSON.stringify([account.imap, account.smtp])

  const set = (patch: Partial<Account>) => {
    setSaved(false)
    setDraft((d) => ({ ...d, ...patch }))
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      if (serverChanged && password) {
        const res = await api.testAccount({ ...draft, password })
        if (!res.ok) {
          setError(`${res.stage === 'smtp' ? 'Outgoing' : 'Incoming'} server: ${res.error}`)
          return
        }
      }
      await api.updateAccount({ account: draft, password: password || undefined })
      setPassword('')
      setSaved(true)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Segmented<'info' | 'server'>
        label="Account section"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'info', label: 'General' },
          { value: 'server', label: 'Servers' }
        ]}
      />

      {tab === 'info' ? (
        <>
          <Group>
            <Item title="Use this account" description="Turn off to stop checking this account without removing it.">
              <Switch label="Enable this account" checked={draft.enabled} onChange={(enabled) => set({ enabled })} />
            </Item>
          </Group>
          <Group title="Details">
            <div className="st-fields">
              <Row label="Description:">
                <input value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </Row>
              <Row label="Email Address:">
                <input value={draft.email} onChange={(e) => set({ email: e.target.value })} />
              </Row>
              <Row label="Full Name:">
                <input value={draft.name} onChange={(e) => set({ name: e.target.value })} />
              </Row>
              <Row label="Provider:">
                <span className="form-static">{getProvider(draft.provider).name}</span>
              </Row>
              <ContactsRow accountId={account.id} />
            </div>
          </Group>
          <Group title="Signature">
            <Item
              stack
              title="Added to new messages"
              description="It also goes above the quoted text in replies and forwards."
            >
              <textarea
                className="signature-input"
                rows={4}
                aria-label="Signature"
                value={draft.signature ?? ''}
                onChange={(e) => set({ signature: e.target.value })}
              />
            </Item>
          </Group>
          {footer}
        </>
      ) : (
        <>
          <Group title="Incoming mail server (IMAP)">
            <div className="st-fields">
              <Row label="User Name:">
                <input value={draft.username} readOnly={oauth} onChange={(e) => set({ username: e.target.value })} />
              </Row>
              {!oauth && (
                <Row label="Password:" hint="Leave empty to keep the saved password.">
                  <input
                    type="password"
                    value={password}
                    placeholder="••••••••"
                    onChange={(e) => {
                      setSaved(false)
                      setPassword(e.target.value)
                    }}
                  />
                </Row>
              )}
              {getProvider(draft.provider).oauth && (
                <Row
                  label="Authentication:"
                  hint={oauth ? 'Signed in with Google.' : 'Sign in with Google instead of an app password.'}
                >
                  <span className="form-inline">
                    <button
                      className="btn"
                      disabled={signingIn || busy}
                      onClick={(e) => {
                        e.preventDefault() // the Row is a <label>
                        googleSignIn()
                      }}
                    >
                      {oauth ? 'Sign In Again…' : 'Sign in with Google…'}
                    </button>
                    {signingIn && (
                      <>
                        <span className="verifying">
                          <span className="spinner" /> Waiting for Google…
                        </span>
                        <button
                          className="link-btn small"
                          onClick={(e) => {
                            e.preventDefault()
                            api.cancelGoogleSignIn()
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </span>
                </Row>
              )}
              <ServerFields kind="imap" value={draft.imap} onChange={(imap) => set({ imap })} />
            </div>
          </Group>
          <Group title="Outgoing mail server (SMTP)">
            <div className="st-fields">
              <ServerFields kind="smtp" value={draft.smtp} onChange={(smtp) => set({ smtp })} />
            </div>
          </Group>
        </>
      )}

      {error && <div className="form-error">{error}</div>}

      {(dirty || saved) && (
        <div className="st-savebar">
          {dirty ? <span className="st-unsaved">Unsaved changes</span> : <span className="saved">Saved</span>}
          <span className="tb-spacer" />
          {dirty && (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  setDraft(account)
                  setPassword('')
                  setError(null)
                }}
              >
                Revert
              </button>
              <button className="btn btn-primary" disabled={busy} onClick={save}>
                {busy ? 'Verifying…' : 'Save'}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
