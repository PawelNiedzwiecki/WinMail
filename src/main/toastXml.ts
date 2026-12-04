/** The most text one line of a toast gets; Windows rejects a toast whose XML passes 5 KB. */
const MAX_LINE = 200

export interface MailToast {
  /** The notification's `id`: Electron routes a button or reply back to it by this. No `&` or `=`. */
  id: string
  title: string
  lines: string[]
  attribution?: string
  /** file: URL of the sender's picture. */
  avatar: string
  /** Placeholder of the reply box; no box without it. */
  reply?: string
  buttons: string[]
  silent: boolean
  group?: { groupId?: string; groupTitle?: string }
}

/** Safe inside XML text and attributes: escaped, and without characters XML 1.0 can't hold. */
function esc(s: string): string {
  return [...s]
    .filter((c) => {
      const n = c.codePointAt(0)!
      return n === 9 || n === 10 || n === 13 || (n >= 32 && (n < 0xd800 || n > 0xdfff) && n !== 0xfffe && n !== 0xffff)
    })
    .slice(0, MAX_LINE)
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * A new-mail toast written out by hand, for what Electron's own template can't do: a round 48 px
 * sender picture, an attribution line and the Windows mail sound. `arguments` follow Electron's format.
 */
export function mailToastXml(t: MailToast): string {
  const { groupId, groupTitle } = t.group ?? {}
  const header = groupId && groupTitle ? `<header id="${esc(groupId)}" title="${esc(groupTitle)}" arguments=""/>` : ''
  const texts = [t.title, ...t.lines.filter(Boolean)].map((line) => `<text>${esc(line)}</text>`).join('')
  const attribution = t.attribution ? `<text placement="attribution">${esc(t.attribution)}</text>` : ''
  const image = `<image placement="appLogoOverride" hint-crop="circle" src="${esc(t.avatar)}"/>`
  const button = (args: string, label: string, extra = '') =>
    `<action activationType="foreground" arguments="${esc(args)}" content="${esc(label)}"${extra}/>`
  const actions = [
    t.reply ? `<input id="reply" type="text" placeHolderContent="${esc(t.reply)}"/>` : '',
    ...t.buttons.map((label, i) => button(`type=action&action=${i}&tag=${t.id}`, label)),
    t.reply ? button(`type=reply&tag=${t.id}`, 'Reply', ' hint-inputId="reply"') : ''
  ].join('')
  const audio = t.silent ? '<audio silent="true"/>' : '<audio src="ms-winsoundevent:Notification.Mail"/>'
  return `<toast>${header}<visual><binding template="ToastGeneric">${texts}${attribution}${image}</binding></visual><actions>${actions}</actions>${audio}</toast>`
}
