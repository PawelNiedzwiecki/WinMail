// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { mailToastXml, type MailToast } from './toastXml'

const toast: MailToast = {
  id: 'abc123',
  title: 'Jane <jane@example.com>',
  lines: ['Q&A "Friday"', 'bad \u0001 char'],
  attribution: 'Work',
  avatar: 'file:///C:/a%20b/x.png',
  reply: 'Reply to Jane…',
  buttons: ['Archive', 'Mark as read'],
  silent: false
}
const parse = (t: MailToast) => new DOMParser().parseFromString(mailToastXml(t), 'text/xml')
const attr = (doc: Document, selector: string, name: string) =>
  Array.from(doc.querySelectorAll(selector), (el) => el.getAttribute(name))

it('is well-formed XML whatever the message says', () => {
  const doc = parse(toast)
  expect(doc.querySelector('parsererror')).toBeNull()
  expect(Array.from(doc.querySelectorAll('text'), (el) => el.textContent)).toEqual([
    'Jane <jane@example.com>',
    'Q&A "Friday"',
    'bad  char',
    'Work'
  ])
})

it('routes buttons and the reply the way Electron reads them', () => {
  expect(attr(parse(toast), 'action', 'arguments')).toEqual([
    'type=action&action=0&tag=abc123',
    'type=action&action=1&tag=abc123',
    'type=reply&tag=abc123'
  ])
})

it('has a round picture and the mail sound, or silence', () => {
  expect(attr(parse(toast), 'image', 'hint-crop')).toEqual(['circle'])
  expect(attr(parse(toast), 'audio', 'src')).toEqual(['ms-winsoundevent:Notification.Mail'])
  expect(attr(parse({ ...toast, silent: true }), 'audio', 'silent')).toEqual(['true'])
})

it('leaves out the reply box and header when there are none', () => {
  const doc = parse({ ...toast, reply: undefined })
  expect(doc.querySelector('input')).toBeNull()
  expect(doc.querySelector('header')).toBeNull()
  expect(attr(parse({ ...toast, group: { groupId: 'g', groupTitle: 'Work' } }), 'header', 'title')).toEqual(['Work'])
})
