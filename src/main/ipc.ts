import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, shell } from 'electron'
import { writeFile } from 'fs/promises'
import type {
  AccountInput,
  Address,
  MessageRef,
  AccountUpdate,
  AiInput,
  InviteAnswer,
  LabelChange,
  LabelColour,
  MailQuery,
  MoveTarget,
  SendInput,
  Settings,
  WaitingInfo
} from '../shared/types'
import type { MailService } from './mail'
import type { Store } from './store'
import type { MailCache } from './cache'
import { cancelSignIn, clientInfo, revoke } from './google'
import { checkClient, parseClientSecretJson } from '../shared/googleClient'
import type { Contacts } from './contacts'
import type { Outbox } from './outbox'
import type { WaitingFor } from './waiting'
import type { Deliveries } from './delivery'
import type { Newsletters } from './newsletters'
import { oneClick, type Unsubscriber } from './unsubscribe'
import { askSearch, briefParagraph, runAi } from './ai'
import { AttachmentGrants, TEMP_ROOT, markFromInternet, saveTempFile } from './attachments'

type Handler = (...args: never[]) => unknown
type Flags = { seen?: boolean; flagged?: boolean }

/** Errors go back as plain data so the renderer gets clean messages. */
function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await (fn as (...a: unknown[]) => unknown)(...args) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}

async function saveDialog(defaultPath: string) {
  const win = BrowserWindow.getFocusedWindow()
  const opts = { defaultPath }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  return res.canceled || !res.filePath ? null : res.filePath
}

/** Prints a document in a hidden window with scripts off; the system print dialog does the rest. */
async function printHtml(html: string): Promise<void> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, javascript: false, contextIsolation: true, nodeIntegration: false }
  })
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    await new Promise<void>((resolve, reject) =>
      win.webContents.print({}, (ok, reason) => (ok || reason === 'cancelled' ? resolve() : reject(new Error(reason))))
    )
  } finally {
    win.destroy()
  }
}

export function registerIpc(
  store: Store,
  mail: MailService,
  contacts: Contacts,
  outbox: Outbox,
  cache: MailCache,
  waiting: WaitingFor,
  deliveries: Deliveries,
  newsletters: Newsletters,
  unsubscriber: Unsubscriber,
  /** The app's own reaction to a settings change: the tray and starting with Windows. */
  settingsChanged: (before: Settings, after: Settings) => void
): void {
  const attachments = new AttachmentGrants([store.outboxDir, TEMP_ROOT])

  handle('accounts:list', () => store.listAccounts())
  handle('accounts:test', (input: AccountInput) => mail.test(input))
  handle('accounts:add', (input: AccountInput) => store.addAccount(input))
  handle('accounts:update', async (u: AccountUpdate) => {
    const before = store.getAccount(u.account.id)
    const acc = store.updateAccount(u)
    // Reconnect only when the connection itself changed, not for a new name or signature.
    const server =
      !!u.password ||
      before.username !== acc.username ||
      before.enabled !== acc.enabled ||
      JSON.stringify([before.imap, before.smtp]) !== JSON.stringify([acc.imap, acc.smtp])
    if (server) await mail.disconnect(acc.id)
    // A different server or login is a different mailbox; any other change still points at the same one.
    const sameBox = (x: string, y: string) => x.toLowerCase() === y.toLowerCase()
    if (!sameBox(before.imap.host, acc.imap.host) || before.imap.port !== acc.imap.port || !sameBox(before.username, acc.username)) {
      cache.forgetAccount(acc.id)
    }
    if (u.password) contacts.rescan(acc.id)
    return acc
  })
  handle('accounts:remove', async (id: string) => {
    await mail.disconnect(id)
    cache.forgetAccount(id)
    if (store.listAccounts().find((a) => a.id === id)?.auth === 'oauth') void revoke(store.getPassword(id))
    store.removeAccount(id)
  })
  handle('accounts:addGoogle', async () => {
    const res = await mail.addGoogleAccount()
    if (res.renewed) contacts.rescan(res.account.id)
    return res
  })
  handle('accounts:reauthGoogle', async (id: string) => {
    const acc = await mail.reauthGoogleAccount(id)
    contacts.rescan(id) // the new sign-in may allow Google Contacts
    return acc
  })
  handle('accounts:cancelGoogle', () => cancelSignIn())
  handle('google:getClient', () => clientInfo())
  handle('google:setClient', (input: { json: string } | { clientId: string; clientSecret: string }) => {
    const parsed = 'json' in input ? parseClientSecretJson(input.json) : checkClient(input.clientId, input.clientSecret)
    if (!parsed.ok) throw new Error(parsed.error)
    store.setGoogleClient(parsed.client)
    return clientInfo()
  })
  handle('google:clearClient', () => {
    store.setGoogleClient(null)
    return clientInfo()
  })

  handle('settings:get', () => store.getSettings())
  handle('settings:set', (s: Settings) => {
    const before = store.getSettings()
    const saved = store.setSettings(s)
    nativeTheme.themeSource = saved.appearance
    deliveries.settingsChanged(before, saved)
    newsletters.settingsChanged(before, saved)
    settingsChanged(before, saved)
    return saved
  })

  handle('mail:mailboxes', (id: string) => mail.listMailboxes(id))
  handle('mail:messages', (id: string, path: string, limit?: number) => mail.listMessages(id, path, limit))
  handle('mail:search', (id: string, path: string, q: string, limit?: number) => mail.search(id, path, q, limit))
  handle('mail:searchQuery', (id: string, path: string, q: MailQuery, limit?: number) => mail.searchQuery(id, path, q, limit))
  handle('mail:thread', (id: string, threadId: string) => mail.listThread(id, threadId))
  handle('labels:list', (id: string) => mail.listLabels(id))
  handle('labels:set', (id: string, path: string, uids: number[], change: LabelChange, v?: string) =>
    mail.setLabels(id, path, uids, change, v)
  )
  handle('labels:create', (id: string, name: string, colour?: LabelColour) => mail.createLabel(id, name, colour))
  handle('labels:update', (id: string, label: string, patch: { name?: string; colour?: LabelColour }) =>
    mail.updateLabel(id, label, patch)
  )
  handle('labels:delete', (id: string, label: string) => mail.deleteLabel(id, label))
  // Read from the copy on this PC; no connection is made.
  handle('mail:cachedMailboxes', (id: string) => mail.cachedMailboxes(id))
  handle('mail:cachedList', (id: string, path: string, limit: number, view?: string) => {
    if (view) {
      const rows = cache.view(id, path, view)
      return rows && { messages: rows.slice(0, limit), more: rows.length > limit }
    }
    return cache.window(id, path, limit)
  })
  handle('mail:cacheSize', () => cache.size())
  handle('mail:clearCache', () => cache.clear())
  handle('mail:message', (id: string, path: string, uid: number, v?: string) => mail.getMessage(id, path, uid, v))
  handle('mail:source', (id: string, path: string, uid: number, v?: string) => mail.getSource(id, path, uid, v))
  handle('mail:flags', (id: string, path: string, uids: number[], f: Flags, v?: string) =>
    mail.setFlags(id, path, uids, f, v)
  )
  handle('mail:markAllRead', (id: string, path: string) => mail.markAllRead(id, path))
  handle('mail:move', (id: string, path: string, uids: number[], t: MoveTarget, v?: string) =>
    mail.move(id, path, uids, t, v)
  )
  handle('mail:moveTo', (id: string, path: string, uids: number[], dest: string, v?: string) =>
    mail.moveTo(id, path, uids, dest, v)
  )
  handle('mail:snooze', (id: string, path: string, uids: number[], until: string, v?: string) =>
    mail.snooze(id, path, uids, until, v)
  )
  handle('mail:unsnooze', (id: string, ids: string[]) => mail.unsnooze(id, ids))
  handle('mail:listSnoozed', () => mail.listSnoozed())
  handle('mail:setSnoozeTime', (id: string, ids: string[], until: string | null) => mail.setSnoozeTime(id, ids, until))
  handle('mail:emptyFolder', (id: string, path: string) => mail.emptyFolder(id, path))
  handle('mail:saveAttachment', async (id: string, path: string, uid: number, index: number, v?: string) => {
    const { filename, content } = await mail.getAttachment(id, path, uid, index, v)
    const file = await saveDialog(filename)
    if (file) {
      await writeFile(file, content)
      await markFromInternet(file)
    }
    return file
  })
  handle('mail:answerInvite', (id: string, path: string, uid: number, answer: InviteAnswer, v?: string) =>
    mail.answerInvite(id, path, uid, answer, v)
  )
  handle('mail:openInvite', async (id: string, path: string, uid: number, v?: string) => {
    const file = await mail.inviteFile(id, path, uid, v)
    const err = await shell.openPath(file)
    if (err) throw new Error(`No calendar app opened the invitation: ${err}`)
  })
  handle('file:saveText', async (name: string, text: string) => {
    const file = await saveDialog(name)
    // Today only "View source" saves through here: the raw message, as the sender wrote it.
    if (file) {
      await writeFile(file, text, 'utf8')
      await markFromInternet(file)
    }
    return file
  })
  handle('file:print', (html: string) => printHtml(html))
  handle('mail:unsubscribe', (url: string) => oneClick(url))
  handle('audit:scan', () => unsubscriber.scan())
  handle('audit:unsubscribe', (keys: string[], opts: { moveToBin: boolean }) => {
    if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string')) throw new Error('Pick the lists to leave.')
    return unsubscriber.unsubscribe(keys, { moveToBin: opts?.moveToBin === true })
  })

  handle('compose:pickAttachments', async () => {
    const win = BrowserWindow.getFocusedWindow()
    const opts = { properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'> }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled) return []
    return Promise.all(res.filePaths.map((path) => attachments.grant(path)))
  })
  // Paths come from webUtils.getPathForFile in the preload, so only real dropped files get here.
  handle('compose:addFiles', (paths: string[]) => {
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) throw new Error('Nothing to attach.')
    return Promise.all(paths.map((path) => attachments.grant(path)))
  })
  handle('compose:saveImage', (name: string, bytes: Uint8Array) => saveTempFile(name, bytes))
  handle('mail:send', async (input: SendInput) => {
    attachments.check(input)
    const messageId = await mail.send(input)
    // The message is out: register the wait before anything else can fail.
    waiting.sent(input, messageId)
    contacts.recordSent(input.accountId, input.to, input.cc, input.bcc)
  })
  handle('mail:saveDraft', (input: SendInput) => {
    attachments.check(input)
    return mail.saveDraft(input)
  })
  handle('mail:deleteDraft', (id: string, uid: number) => mail.deleteDraft(id, uid))
  handle('mail:openDraft', (id: string, path: string, uid: number, v?: string) => mail.openDraft(id, path, uid, v))
  handle('outbox:schedule', (input: SendInput, sendAt: string) => {
    attachments.check(input)
    return outbox.schedule(input, sendAt)
  })
  handle('outbox:queue', (input: SendInput) => {
    attachments.check(input)
    return outbox.queue(input)
  })
  handle('outbox:takeFailed', () => outbox.takeFailed())
  handle('outbox:list', () => outbox.list())
  handle('outbox:cancel', (id: string) => outbox.cancel(id))
  handle('outbox:sendNow', (id: string) => outbox.sendNow(id))
  ipcMain.on('app:emoji', () => app.showEmojiPanel())

  handle('waiting:list', () => waiting.list())
  handle('waiting:stop', (id: string) => waiting.stop(id))
  handle('waiting:restore', (item: WaitingInfo) => waiting.restore(item))
  handle('waiting:longer', (id: string, days: number) => {
    if (typeof days !== 'number' || !Number.isFinite(days)) throw new Error('Choose how long to wait.')
    return waiting.longer(id, days)
  })
  handle('waiting:message', (id: string) => waiting.message(id))
  handle('mail:findSent', (id: string, messageId: string) => mail.findSent(id, messageId))

  handle('delivery:state', () => deliveries.state())
  handle('delivery:now', () => deliveries.deliverNow())
  handle('delivery:list', () => deliveries.records())
  handle('delivery:briefSummary', (id: string) => {
    const record = deliveries.records().find((r) => r.id === id)
    if (!record) throw new Error('That delivery is no longer kept.')
    return briefParagraph(store, record)
  })

  handle('newsletters:count', () => newsletters.countInbox())
  handle('newsletters:moveInbox', () => newsletters.moveInbox())
  handle('newsletters:rule', (sender: Address, rule: 'always' | 'never' | null, message?: MessageRef) => {
    if (!sender || typeof sender.email !== 'string' || !sender.email.includes('@')) throw new Error('That sender has no address.')
    if (rule !== 'always' && rule !== 'never' && rule !== null) throw new Error('Unknown rule.')
    return newsletters.setRule({ name: String(sender.name ?? ''), email: sender.email }, rule, message)
  })

  handle('ai:available', () => store.hasAiKey())
  handle('ai:setKey', (key: string | null) => store.setAiKey(key?.trim() || null))
  // The Brief's paragraph goes through `delivery:briefSummary`, which builds what is sent from the saved record.
  handle('ai:run', (input: AiInput) => {
    if (input?.task === 'brief') throw new Error('Use briefSummary for the Brief.')
    return runAi(store, input)
  })
  handle('ai:search', (question: string) => askSearch(store, question))

  handle('contacts:list', (id: string) => contacts.list(id))
  handle('contacts:suggest', (id: string) => contacts.suggest(id))
  handle('contacts:status', (id: string) => contacts.status(id))
  handle('contacts:hide', (id: string, email: string) => {
    if (typeof id !== 'string' || typeof email !== 'string') throw new Error('Nothing to hide.')
    contacts.hide(id, email)
  })
}
