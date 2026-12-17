import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  nativeTheme,
  screen,
  session,
  type MenuItemConstructorOptions,
  type Tray
} from 'electron'
import { join } from 'path'
import { release } from 'os'
import { Store } from './store'
import { MailService } from './mail'
import { MailCache } from './cache'
import { registerIpc } from './ipc'
import { useCustomClientFrom } from './google'
import { Contacts } from './contacts'
import { Outbox } from './outbox'
import { Notifier } from './notifications'
import { WaitingFor } from './waiting'
import { Deliveries } from './delivery'
import { Newsletters } from './newsletters'
import { Unsubscriber } from './unsubscribe'
import { isHeld } from '../shared/delivery'
import { cleanTemp } from './attachments'
import { loadWindowState, trackWindowState } from './windowState'
import { createTray } from './tray'
import { watchConnectivity } from './connectivity'
import { readMailto } from '../shared/mailto'
import { frameMayLoad } from '../shared/links'
import type { MailtoEvent, MessageSummary, OpenMessageEvent, Settings, WaitingInfo, WaitingOpenEvent } from '../shared/types'
// Copied next to the build output, so it is there in dev and in the installed app alike.
import appIcon from '../../build/icon.ico?asset'

const CONTACTS_SCAN_DELAY_MS = 20_000
/** How often snoozed mail, scheduled sends and Waiting for nudges are checked. */
const TIMER_MS = 30_000
/** How long a closing window waits for the renderer to save drafts. */
const CLOSE_TIMEOUT_MS = 10_000
/** Quitting never takes longer than this, even with a dead network. */
const QUIT_TIMEOUT_MS = 15_000
const MIN_WIDTH = 900
const MIN_HEIGHT = 560
/** A pop-out compose window: opening size, smallest size, and the title bar the header sits under. */
const POPOUT_WIDTH = 780
const POPOUT_HEIGHT = 680
const POPOUT_MIN_WIDTH = 520
const POPOUT_MIN_HEIGHT = 420
const POPOUT_BAR = 40
/** Each further pop-out opens this far down and right of the last, so they don't hide each other. */
const POPOUT_CASCADE = 28
/** A message in a window of its own (double-click in the list). */
const READER_WIDTH = 860
const READER_HEIGHT = 780
const READER_MIN_WIDTH = 480
const READER_MIN_HEIGHT = 400
const READER_BAR = 40
/** A crashed page reloads at most this often before the window is left as it is. */
const MAX_RELOADS = 3
const RELOAD_WINDOW_MS = 60_000
/** Windows starts WinMail with this at sign-in (Start with Windows): it starts in the tray, window hidden. */
const HIDDEN_ARG = '--hidden'

let mail: MailService | null = null
let outbox: Outbox | null = null
let cache: MailCache | null = null
let mainWin: BrowserWindow | null = null
/** Pop-out compose windows by web contents id: what each was opened with, and the drafts it has held. */
const popouts = new Map<number, { win: BrowserWindow; payload: unknown; drafts: Set<string> }>()
const draftKey = (accountId: unknown, uid: unknown) =>
  typeof accountId === 'string' && typeof uid === 'number' ? `${accountId}|${uid}` : ''
/** Message windows by web contents id, with the message each shows. */
const readers = new Map<number, { win: BrowserWindow; summary: MessageSummary }>()
const mainWindow = () => (mainWin && !mainWin.isDestroyed() ? mainWin : null)
/** Windows whose renderer has saved its drafts, or can't, so they may close. */
const mayClose = new WeakSet<BrowserWindow>()
/** The notification-area icon while WinMail may run in the background (Windows, Keep running on). */
let tray: Tray | null = null
/** The user is really quitting (tray Quit, signing out of Windows, an app quit): windows close instead of hiding. */
let quitRequested = false
/** Closing the main window hides it to the tray instead, so notifications and timers carry on. */
const hidesOnClose = () => !!tray && !quitRequested

/**
 * Electron's default menu binds Ctrl+R to reload and Ctrl+W to close, which would reload the
 * window on Reply and lose open drafts. Keep only the edit commands, plus DevTools in development.
 */
function setMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    }
  ]
  if (!app.isPackaged) template.push({ label: 'View', submenu: [{ role: 'toggleDevTools' }] })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Right-click in a text field: spelling suggestions and the usual edit commands. */
function showContextMenu(win: BrowserWindow, p: Electron.ContextMenuParams): void {
  const items: MenuItemConstructorOptions[] = []
  if (p.isEditable) {
    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) {
        items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) })
      }
      if (!p.dictionarySuggestions.length) items.push({ label: 'No Suggestions', enabled: false })
      items.push(
        {
          label: 'Add to Dictionary',
          click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord)
        },
        { type: 'separator' }
      )
    }
    const f = p.editFlags
    items.push(
      { role: 'undo', enabled: f.canUndo },
      { role: 'redo', enabled: f.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: f.canCut },
      { role: 'copy', enabled: f.canCopy },
      { role: 'paste', enabled: f.canPaste },
      { type: 'separator' },
      { role: 'selectAll', enabled: f.canSelectAll }
    )
  } else if (p.selectionText.trim()) {
    items.push({ role: 'copy' })
  }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
}

function overlay(height = 52) {
  return {
    color: '#00000000',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffff' : '#000000',
    height
  }
}

const isWin = process.platform === 'win32'
// Mica needs Windows 11 (build 22000+). Windows 10 gets a solid sidebar.
const mica = isWin && Number(release().split('.')[2] ?? 0) >= 22000

const webPreferences = () => ({
  preload: join(__dirname, '../preload/index.js'),
  additionalArguments: [mica ? '--winmail-mica=1' : '--winmail-mica=0'],
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false
})

/** Brings the main window forward, also from the tray or the background. */
function showMain(): BrowserWindow | null {
  const w = mainWindow()
  if (!w) return null
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
  return w
}

/**
 * A mailto: link becomes a new message in the main window, From the account whose message held it: a message
 * window knows its account; in the main window the renderer uses the message on show.
 */
function composeMailto(from: BrowserWindow, url: string): void {
  const fields = readMailto(url)
  const main = mainWindow()
  if (!fields || !main) return
  const accountId = readers.get(from.webContents.id)?.summary.accountId
  const e: MailtoEvent = accountId ? { ...fields, accountId } : fields
  if (from !== main) showMain()
  main.webContents.send('app:mailto', e)
}

/** A link leaving the app: web pages open in the default browser, mailto: in WinMail's own Compose. */
function openLink(win: BrowserWindow, url: string): void {
  if (/^mailto:/i.test(url)) composeMailto(win, url)
  else if (/^https?:/i.test(url)) void shell.openExternal(url)
}

/** What every window does alike: keep links out, save drafts before closing, recover from crashes. */
function wireWindow(win: BrowserWindow, overlayHeight?: number, onHide?: () => void): void {
  // Links in emails never open inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openLink(win, url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) {
      e.preventDefault()
      openLink(win, url)
    }
  })
  // The message frame too: a link there that doesn't open a new window (an SVG <a>) would load the page inside it.
  win.webContents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame || frameMayLoad(e.url)) return
    e.preventDefault()
    openLink(win, e.url)
  })

  const theme = () => {
    if (isWin && !win.isDestroyed()) win.setTitleBarOverlay(overlay(overlayHeight))
  }
  nativeTheme.on('updated', theme)
  win.on('closed', () => nativeTheme.off('updated', theme))

  // Let the renderer save open drafts first; it answers with app:close-ready.
  win.on('close', (e) => {
    // The main window, running in the background: it hides and its drafts stay open as they are.
    if (onHide && hidesOnClose()) {
      e.preventDefault()
      win.hide()
      onHide()
      return
    }
    // Nothing to save while the page is still loading or after it crashed.
    if (mayClose.has(win) || win.webContents.isCrashed() || win.webContents.isLoadingMainFrame()) return
    e.preventDefault()
    win.webContents.send('app:close-requested')
    setTimeout(() => {
      mayClose.add(win)
      if (!win.isDestroyed()) win.close()
    }, CLOSE_TIMEOUT_MS)
  })

  // A crashed renderer comes back; Compose restores its drafts from the recovery copy. Lasting
  // failures (it can't start, security software blocks it) aren't retried forever.
  const reloads: number[] = []
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer] gone:', details.reason)
    // Nothing left in the page to wait for when the window closes.
    mayClose.add(win)
    const now = Date.now()
    while (reloads.length && now - reloads[0]! > RELOAD_WINDOW_MS) reloads.shift()
    const retry = ['crashed', 'oom', 'killed', 'abnormal-exit', 'memory-eviction'].includes(details.reason)
    if (!retry || reloads.length >= MAX_RELOADS || win.isDestroyed()) return
    reloads.push(now)
    win.webContents.reload()
  })
  // A fresh page can ask before closing again.
  win.webContents.on('did-finish-load', () => mayClose.delete(win))

  win.webContents.on('context-menu', (_e, p) => showContextMenu(win, p))
  // Where a hovered link goes, for the pill at the bottom left; Chromium reports links in the message frame too.
  win.webContents.on('update-target-url', (_e, url) => {
    if (!win.isDestroyed()) win.webContents.send('app:link-hover', url)
  })
}

function loadRenderer(win: BrowserWindow, hash?: string): void {
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) win.loadURL(hash ? `${dev}#${hash}` : dev)
  else win.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

/**
 * The main window. `hidden` keeps it out of sight until the tray opens it (Start with Windows). `onHide` runs when
 * closing it only hid it.
 */
function createWindow(hidden = false, onHide: () => void = () => {}): BrowserWindow {

  // Reopen where it was last; the first time (or if that spot is gone) open large on big screens:
  // most of the usable area, but never smaller than the old default.
  const saved = loadWindowState(MIN_WIDTH, MIN_HEIGHT)
  const area = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(area.width, Math.max(1280, Math.round(area.width * 0.85)))
  const height = Math.min(area.height, Math.max(820, Math.round(area.height * 0.9)))

  const win = new BrowserWindow({
    ...(saved ? saved.bounds : { width, height }),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: 'WinMail',
    titleBarStyle: 'hidden',
    titleBarOverlay: isWin ? overlay() : undefined,
    backgroundMaterial: mica ? 'mica' : undefined,
    backgroundColor: mica ? '#00000000' : undefined,
    icon: appIcon,
    webPreferences: webPreferences()
  })

  // Maximizing shows a window, so a hidden one waits until it is first shown.
  if (saved?.maximized) {
    if (hidden) win.once('show', () => win.maximize())
    else win.maximize()
  }
  trackWindowState(win)
  if (!hidden) win.once('ready-to-show', () => win.show())

  wireWindow(win, undefined, onHide)
  // Signing out or shutting down closes the window for real.
  win.on('query-session-end', () => {
    quitRequested = true
  })
  // Pop-out compose and message windows belong to this one: they close with it, each saving its draft first.
  win.on('closed', () => {
    for (const { win: p } of [...popouts.values(), ...readers.values()]) if (!p.isDestroyed()) p.close()
  })
  loadRenderer(win)
  return win
}

/**
 * A secondary window over the middle of the main one, the `index`-th a little below and right of
 * the one before, kept on the screen.
 */
interface ChildSize {
  width: number
  height: number
  minWidth: number
  minHeight: number
  /** Height of the title bar the page draws under the window buttons. */
  bar: number
}

function childWindow(title: string, size: ChildSize, index: number): BrowserWindow {
  const parent = mainWindow()
  const area = screen.getDisplayMatching(parent?.getBounds() ?? screen.getPrimaryDisplay().bounds).workArea
  const width = Math.min(size.width, area.width)
  const height = Math.min(size.height, area.height)
  const around = parent?.getBounds() ?? area
  const shift = (index % 6) * POPOUT_CASCADE
  const x = Math.round(around.x + (around.width - width) / 2 + shift)
  const y = Math.round(around.y + (around.height - height) / 2 + shift)

  return new BrowserWindow({
    width,
    height,
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    minWidth: Math.min(size.minWidth, width),
    minHeight: Math.min(size.minHeight, height),
    show: false,
    title,
    titleBarStyle: 'hidden',
    titleBarOverlay: isWin ? overlay(size.bar) : undefined,
    backgroundMaterial: mica ? 'mica' : undefined,
    backgroundColor: mica ? '#00000000' : undefined,
    icon: appIcon,
    webPreferences: webPreferences()
  })
}

/** Opens a compose card in a window of its own, a little below and right of the last one. */
function createPopout(payload: unknown): void {
  const win = childWindow(
    'New Message',
    { width: POPOUT_WIDTH, height: POPOUT_HEIGHT, minWidth: POPOUT_MIN_WIDTH, minHeight: POPOUT_MIN_HEIGHT, bar: POPOUT_BAR },
    popouts.size
  )
  const id = win.webContents.id
  const session = (payload as { session?: { accountId?: unknown; draftUid?: unknown } } | null)?.session
  popouts.set(id, { win, payload, drafts: new Set([draftKey(session?.accountId, session?.draftUid)].filter(Boolean)) })
  win.on('closed', () => popouts.delete(id))
  win.once('ready-to-show', () => win.show())
  wireWindow(win, POPOUT_BAR)
  loadRenderer(win, 'popout')
}

/** Opens a message in a window of its own, or brings forward the window already showing it. */
function openReader(summary: MessageSummary): void {
  if (!summary || typeof summary.key !== 'string' || typeof summary.accountId !== 'string') {
    throw new Error('No message to open.')
  }
  for (const r of readers.values()) {
    if (r.summary.key !== summary.key || r.win.isDestroyed()) continue
    if (r.win.isMinimized()) r.win.restore()
    r.win.focus()
    return
  }
  const win = childWindow(
    summary.subject || 'Message',
    { width: READER_WIDTH, height: READER_HEIGHT, minWidth: READER_MIN_WIDTH, minHeight: READER_MIN_HEIGHT, bar: READER_BAR },
    readers.size
  )
  const id = win.webContents.id
  readers.set(id, { win, summary })
  win.on('closed', () => readers.delete(id))
  win.once('ready-to-show', () => win.show())
  wireWindow(win, READER_BAR)
  loadRenderer(win, 'message')
}

/** The compose session id inside a pop-out payload (`{ session: { id } }`), if it has one. */
function idOf(payload: unknown): string {
  const id = (payload as { session?: { id?: unknown } } | null)?.session?.id
  return typeof id === 'string' ? id : ''
}

/** Pop-out windows: the main window opens them, they hand things back to it. */
function registerPopouts(): void {
  const answer = (fn: () => unknown) => {
    try {
      return { ok: true, value: fn() }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
  ipcMain.handle('popout:open', (e, payload: unknown) =>
    answer(() => {
      if (e.sender !== mainWindow()?.webContents) throw new Error('Pop-out windows open from the main window.')
      createPopout(payload)
    })
  )
  ipcMain.handle('popout:payload', (e) => answer(() => popouts.get(e.sender.id)?.payload ?? null))
  ipcMain.handle('reader:open', (e, summary: MessageSummary) =>
    answer(() => {
      if (e.sender !== mainWindow()?.webContents) throw new Error('Message windows open from the main window.')
      openReader(summary)
    })
  )
  ipcMain.handle('reader:payload', (e) => answer(() => readers.get(e.sender.id)?.summary ?? null))
  ipcMain.handle('popout:list', () => answer(() => [...popouts.values()].map((p) => idOf(p.payload)).filter(Boolean)))
  // Each save gives the draft a new UID. Earlier ones are kept, for a Drafts list that hasn't reloaded yet.
  ipcMain.on('popout:draft', (e, accountId: unknown, uid: unknown) => {
    const key = draftKey(accountId, uid)
    if (key) popouts.get(e.sender.id)?.drafts.add(key)
  })
  ipcMain.handle('popout:focusDraft', (e, accountId: unknown, uid: unknown) =>
    answer(() => {
      if (e.sender !== mainWindow()?.webContents) return false
      const open = [...popouts.values()].find((p) => !p.win.isDestroyed() && p.drafts.has(draftKey(accountId, uid)))
      if (!open) return false
      if (open.win.isMinimized()) open.win.restore()
      open.win.show()
      open.win.focus()
      return true
    })
  )
  // Only pop-outs and message windows speak to the main window this way; it has its own channels.
  ipcMain.on('popout:send', (e, message: unknown) => {
    if (popouts.has(e.sender.id) || readers.has(e.sender.id)) mainWindow()?.webContents.send('popout:message', message)
  })
}

// A second copy would share winmail.json and the IMAP connections; focus the first instead.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Also how a hidden window comes back when WinMail is started again from the Start menu.
  app.on('second-instance', () => void showMain())

  app.whenReady().then(() => {
    // The only browser permission WinMail uses is writing text to the clipboard ("View source > Copy").
    // Camera, location, MIDI and the rest are denied, whatever a page asks for.
    const allowed = (permission: string) => permission === 'clipboard-sanitized-write'
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed(permission)))
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed(permission))
    // Windows shows notifications only for an app with an AppUserModelID; match the installer's appId.
    // Dev runs get their own: the taskbar picks its icon by this ID, so a Start Menu shortcut
    // pointing at the dev Electron could replace the installed app's icon.
    if (process.platform === 'win32') {
      app.setAppUserModelId(app.isPackaged ? 'com.pawel.winmail' : 'com.pawel.winmail.dev')
    }
    let store: Store
    try {
      store = new Store()
      useCustomClientFrom(() => store.getGoogleClient())
    } catch (err) {
      dialog.showErrorBox('WinMail could not start', err instanceof Error ? err.message : String(err))
      app.quit()
      return
    }
    // Drives prefers-color-scheme in the renderer and the title bar buttons.
    nativeTheme.themeSource = store.getSettings().appearance
    const send = (channel: string, payload?: unknown) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, payload)
    }
    const open = (e: OpenMessageEvent) => {
      const w = mainWindow()
      if (!w) return
      if (w.isMinimized()) w.restore()
      w.show()
      w.focus()
      w.webContents.send('mail:open', e)
    }
    const showWaiting = (e: WaitingOpenEvent) => {
      const w = mainWindow()
      if (!w) return
      if (w.isMinimized()) w.restore()
      w.show()
      w.focus()
      w.webContents.send('waiting:open', e)
    }
    const showBrief = () => {
      const w = mainWindow()
      if (!w) return
      if (w.isMinimized()) w.restore()
      w.show()
      w.focus()
      w.webContents.send('delivery:showBrief')
    }
    // The notifier needs the outbox, which needs the mail service; it is set just below.
    let notifier: Notifier | null = null
    const announce = (accountId: string, list: MessageSummary[]) => void notifier?.announce(accountId, list)
    const mailCache = (cache = new MailCache())
    const mailService = new MailService(
      store,
      mailCache,
      (e) => send('mail:changed', e),
      (e) => send('mail:progress', e),
      announce
    )
    mail = mailService
    const contacts = new Contacts(store, mailService, (id) => send('contacts:changed', id))
    const deliveries = new Deliveries(
      store,
      mailService,
      () => send('delivery:changed'),
      (record) => notifier?.delivered(record)
    )
    mailService.holdBy(() => deliveries.rule())
    const newsletters = new Newsletters(store, mailService, () => send('newsletters:changed'))
    mailService.watchInbox((accountId) => void newsletters.sweep(accountId))
    const waiting = new WaitingFor(
      store,
      mailService,
      () => send('waiting:changed'),
      (items: WaitingInfo[]) => notifier?.nudge(items)
    )
    const queue = new Outbox(
      store,
      mailService,
      () => send('outbox:changed'),
      (e) => send('outbox:event', e),
      (input, messageId) => {
        waiting.sent(input, messageId)
        contacts.recordSent(input.accountId, input.to, input.cc, input.bcc)
      }
    )
    outbox = queue
    notifier = new Notifier({
      store,
      mail: mailService,
      outbox: queue,
      contacts,
      window: mainWindow,
      open,
      changed: (e) => send('mail:changed', e),
      showWaiting,
      stopWaiting: (id) => {
        try {
          waiting.stop(id)
        } catch {
          // Already answered or stopped in the window.
        }
      },
      // Announced mail is all Inbox mail.
      held: (m) => isHeld(m, deliveries.rule()) || newsletters.willMove(m),
      showBrief
    })
    setMenu()
    /** Really quits: each window saves its drafts and closes; the last one to go quits (window-all-closed). */
    const quitApp = () => {
      quitRequested = true
      const open = BrowserWindow.getAllWindows()
      if (!open.length) app.quit()
      for (const w of open) w.close()
    }
    /** The tray follows Keep running (Windows only: elsewhere closing works as it always has). */
    const syncTray = (s: Settings) => {
      if (isWin && s.keepRunning && !tray) {
        tray = createTray(appIcon, {
          open: () => void showMain(),
          checkMail: () => mainWindow()?.webContents.send('app:check-mail'),
          quit: quitApp
        })
      } else if (!(isWin && s.keepRunning) && tray) {
        tray.destroy()
        tray = null
      }
    }
    /** Start with Windows: only for the installed app, so a dev run never registers the dev Electron. */
    const syncLoginItem = (s: Settings) => {
      if (!isWin || !app.isPackaged) return
      if (app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin === s.startWithWindows) return
      app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: [HIDDEN_ARG] })
    }
    /** The first time closing only hides the window, the tray says so. */
    const onHidden = () => {
      if (tray && store.takeTrayHint()) {
        tray.displayBalloon({
          iconType: 'info',
          title: 'WinMail is still running',
          content:
            "New mail still notifies you. Open WinMail from this icon, or quit it from the icon's menu. You can change this in Settings > General."
        })
      }
    }
    syncTray(store.getSettings())
    syncLoginItem(store.getSettings())
    const settingsChanged = (before: Settings, after: Settings) => {
      if (before.keepRunning !== after.keepRunning) syncTray(after)
      if (before.startWithWindows !== after.startWithWindows) syncLoginItem(after)
    }
    registerIpc(
      store,
      mailService,
      contacts,
      queue,
      mailCache,
      waiting,
      deliveries,
      newsletters,
      new Unsubscriber(store, mailService),
      settingsChanged
    )
    ipcMain.on('app:close-ready', (e) => {
      const w = BrowserWindow.fromWebContents(e.sender)
      if (!w) return
      mayClose.add(w)
      w.close()
    })
    queue.resume()
    void queue.cleanup()
    void cleanTemp()
    const tick = () => {
      void mailService.wakeSnoozed()
      void queue.sendDue()
      void waiting.check()
      void deliveries.tick()
      // The first run, after the first mailbox load, also moves what came while WinMail was closed.
      void newsletters.tick()
    }
    setTimeout(tick, CONTACTS_SCAN_DELAY_MS)
    setInterval(tick, TIMER_MS)
    // After sleep or a network change, reconnect at once so IDLE watches the Inbox again; the window reloads when it does.
    watchConnectivity(() => mailService.reconnectAll())
    registerPopouts()
    // Started at sign-in: stay in the tray, unless there is no tray to come back from or a warning to show.
    const startHidden = process.argv.includes(HIDDEN_ARG) && !!tray && !store.recoveredFrom
    const win = (mainWin = createWindow(startHidden, onHidden))
    // Let the first mailbox load finish before scanning mail for contacts.
    setTimeout(() => void contacts.scan(), CONTACTS_SCAN_DELAY_MS)
    setTimeout(() => {
      mailCache.prune(store.listAccounts().map((a) => a.id))
      mailService.trimCache()
    }, CONTACTS_SCAN_DELAY_MS)
    if (store.recoveredFrom) {
      const backup = store.recoveredFrom
      win.once('ready-to-show', () =>
        dialog.showMessageBox(win, {
          type: 'warning',
          message: 'Your WinMail settings could not be read',
          detail: `WinMail started with empty settings. The damaged file was kept at:\n${backup}`
        })
      )
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWin = createWindow(false, onHidden)
    })
  })
}

let quitting = false
// Messages still inside the undo delay go out now, then connections close; all within a deadline.
app.on('before-quit', (e) => {
  quitRequested = true
  if (quitting) return
  quitting = true
  e.preventDefault()
  const work = (async () => {
    await outbox?.flush().catch((err) => console.error('[outbox] flush failed:', err))
    await mail?.disconnectAll()
  })()
  const deadline = new Promise((resolve) => setTimeout(resolve, QUIT_TIMEOUT_MS))
  void Promise.race([work, deadline]).finally(() => {
    cache?.close()
    app.exit(0)
  })
})

// With Keep running on, the main window only hides, so this means quitting (or Keep running is off).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || quitRequested) app.quit()
})
