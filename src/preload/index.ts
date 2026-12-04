import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { WinMailApi } from '../shared/types'

const mica = process.argv.includes('--winmail-mica=1')

/** Pasted images bigger than this have to be attached as files instead; matches main. */
const MAX_PASTE_BYTES = 25 * 1024 * 1024

window.addEventListener('DOMContentLoaded', () => {
  if (mica) document.documentElement.classList.add('has-mica')
})

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await ipcRenderer.invoke(channel, ...args)) as
    | { ok: true; value: T }
    | { ok: false; error: string }
  if (!res.ok) throw new Error(res.error)
  return res.value
}

/** Subscribes to an event from the main process; returns the unsubscribe function. */
function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const h = (_e: IpcRendererEvent, d: T) => cb(d)
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.removeListener(channel, h)
}

const api: WinMailApi = {
  platform: process.platform,
  mica,

  listAccounts: () => call('accounts:list'),
  testAccount: (input) => call('accounts:test', input),
  addAccount: (input) => call('accounts:add', input),
  updateAccount: (u) => call('accounts:update', u),
  removeAccount: (id) => call('accounts:remove', id),
  addGoogleAccount: () => call('accounts:addGoogle'),
  reauthGoogleAccount: (id) => call('accounts:reauthGoogle', id),
  cancelGoogleSignIn: () => call('accounts:cancelGoogle'),
  getGoogleClient: () => call('google:getClient'),
  setGoogleClient: (input) => call('google:setClient', input),
  clearGoogleClient: () => call('google:clearClient'),

  getSettings: () => call('settings:get'),
  setSettings: (s) => call('settings:set', s),

  listMailboxes: (id) => call('mail:mailboxes', id),
  listMessages: (id, path, limit) => call('mail:messages', id, path, limit),
  search: (id, path, q, limit) => call('mail:search', id, path, q, limit),
  searchQuery: (id, path, q, limit) => call('mail:searchQuery', id, path, q, limit),
  listThread: (id, threadId) => call('mail:thread', id, threadId),
  listLabels: (id) => call('labels:list', id),
  setLabels: (id, path, uids, change, v) => call('labels:set', id, path, uids, change, v),
  createLabel: (id, name, colour) => call('labels:create', id, name, colour),
  updateLabel: (id, label, patch) => call('labels:update', id, label, patch),
  deleteLabel: (id, label) => call('labels:delete', id, label),
  getMessage: (id, path, uid, v) => call('mail:message', id, path, uid, v),
  getSource: (id, path, uid, v) => call('mail:source', id, path, uid, v),
  setFlags: (id, path, uids, flags, v) => call('mail:flags', id, path, uids, flags, v),
  markAllRead: (id, path) => call('mail:markAllRead', id, path),
  move: (id, path, uids, target, v) => call('mail:move', id, path, uids, target, v),
  moveTo: (id, path, uids, dest, v) => call('mail:moveTo', id, path, uids, dest, v),
  snooze: (id, path, uids, until, v) => call('mail:snooze', id, path, uids, until, v),
  unsnooze: (id, ids) => call('mail:unsnooze', id, ids),
  listSnoozed: () => call('mail:listSnoozed'),
  setSnoozeTime: (id, ids, until) => call('mail:setSnoozeTime', id, ids, until),
  emptyFolder: (id, path) => call('mail:emptyFolder', id, path),
  saveAttachment: (id, path, uid, index, v) => call('mail:saveAttachment', id, path, uid, index, v),
  answerInvite: (id, path, uid, answer, v) => call('mail:answerInvite', id, path, uid, answer, v),
  openInvite: (id, path, uid, v) => call('mail:openInvite', id, path, uid, v),
  saveText: (name, text) => call('file:saveText', name, text),
  print: (html) => call('file:print', html),
  unsubscribe: (url) => call('mail:unsubscribe', url),

  pickAttachments: () => call('compose:pickAttachments'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  addDroppedFiles: async (files) => {
    // A page can pass any object; only a real array is copied into this world, and every
    // element must be a genuine File or getPathForFile throws.
    if (!Array.isArray(files)) throw new TypeError('Expected a list of files.')
    return call('compose:addFiles', Array.from(files, (f) => webUtils.getPathForFile(f)))
  },
  saveClipboardImage: async (file) => {
    if (file.size > MAX_PASTE_BYTES) throw new Error('This image is too large to paste. Attach it as a file instead.')
    return call('compose:saveImage', file.name || 'image.png', new Uint8Array(await file.arrayBuffer()))
  },
  send: (input) => call('mail:send', input),
  queueSend: (input) => call('outbox:queue', input),
  takeFailedSends: () => call('outbox:takeFailed'),
  onOutbox: (cb) => on('outbox:event', cb),
  saveDraft: (input) => call('mail:saveDraft', input),
  deleteDraft: (id, uid) => call('mail:deleteDraft', id, uid),
  openDraft: (id, path, uid, v) => call('mail:openDraft', id, path, uid, v),
  scheduleSend: (input, sendAt) => call('outbox:schedule', input, sendAt),
  listScheduled: () => call('outbox:list'),
  cancelScheduled: (id) => call('outbox:cancel', id),
  sendScheduledNow: (id) => call('outbox:sendNow', id),
  onScheduledChanged: (cb) => on('outbox:changed', cb),

  listWaiting: () => call('waiting:list'),
  stopWaiting: (id) => call('waiting:stop', id),
  restoreWaiting: (item) => call('waiting:restore', item),
  waitLonger: (id, days) => call('waiting:longer', id, days),
  waitingMessage: (id) => call('waiting:message', id),
  findSent: (id, messageId) => call('mail:findSent', id, messageId),
  onWaitingChanged: (cb) => on('waiting:changed', cb),
  onWaitingOpen: (cb) => on('waiting:open', cb),
  getDelivery: () => call('delivery:state'),
  deliverNow: () => call('delivery:now'),
  listDeliveries: () => call('delivery:list'),
  onDeliveryChanged: (cb) => on('delivery:changed', cb),
  briefSummary: (id) => call('delivery:briefSummary', id),
  onShowBrief: (cb) => on('delivery:showBrief', cb),
  countInboxNewsletters: () => call('newsletters:count'),
  moveInboxNewsletters: () => call('newsletters:moveInbox'),
  setNewsletterRule: (sender, rule, message) => call('newsletters:rule', sender, rule, message),
  onNewslettersChanged: (cb) => on('newsletters:changed', cb),
  scanMailingLists: () => call('audit:scan'),
  unsubscribeLists: (keys, opts) => call('audit:unsubscribe', keys, opts),

  aiAvailable: () => call('ai:available'),
  setAiKey: (key) => call('ai:setKey', key),
  ai: (input) => call('ai:run', input),
  aiSearch: (question) => call('ai:search', question),

  listContacts: (id) => call('contacts:list', id),
  suggestContacts: (id) => call('contacts:suggest', id),
  contactsStatus: (id) => call('contacts:status', id),
  hideContact: (id, email) => call('contacts:hide', id, email),
  onContactsChanged: (cb) => on('contacts:changed', cb),

  cachedMailboxes: (id) => call('mail:cachedMailboxes', id),
  cachedList: (id, path, limit, view) => call('mail:cachedList', id, path, limit, view),
  cacheSize: () => call('mail:cacheSize'),
  clearCache: () => call('mail:clearCache'),

  onMailChanged: (cb) => on('mail:changed', cb),
  onMailProgress: (cb) => on('mail:progress', cb),
  onOpenMessage: (cb) => on('mail:open', cb),
  onMailto: (cb) => on('app:mailto', cb),
  onLinkHover: (cb) => on('app:link-hover', cb),
  onCheckMail: (cb) => on('app:check-mail', cb),

  testNotification: () => call('notify:test'),
  onNotificationAvatar: (draw) =>
    on<{ id: number; name: string; email: string }>('notify:avatar', (r) => {
      draw(r.name, r.email)
        .catch(() => '')
        .then((url) => ipcRenderer.send('notify:avatar-done', r.id, url))
    }),
  setTaskbarBadge: (count, image) => ipcRenderer.send('app:badge', count, image),

  showEmojiPanel: () => ipcRenderer.send('app:emoji'),
  onCloseRequested: (cb) => on('app:close-requested', cb),
  closeReady: () => ipcRenderer.send('app:close-ready'),

  openComposeWindow: (payload) => call('popout:open', payload),
  popoutPayload: () => call('popout:payload'),
  listPopouts: () => call('popout:list'),
  popoutDraft: (accountId, uid) => ipcRenderer.send('popout:draft', accountId, uid),
  focusPopoutDraft: (accountId, uid) => call('popout:focusDraft', accountId, uid),
  popoutSend: (message) => ipcRenderer.send('popout:send', message),
  onPopoutMessage: (cb) => on('popout:message', cb),

  openMessageWindow: (summary) => call('reader:open', summary),
  messageWindowPayload: () => call('reader:payload')
}

contextBridge.exposeInMainWorld('winmail', api)
