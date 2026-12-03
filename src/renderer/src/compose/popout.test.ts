// @vitest-environment jsdom
import type { MessageSummary } from '@shared/types'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  focusPopoutDraft: vi.fn(),
  openDraft: vi.fn(),
  openComposeWindow: vi.fn(),
  cancelScheduled: vi.fn(),
  onPopoutMessage: vi.fn()
}))
vi.mock('../api', () => ({ api }))
const toasts = vi.hoisted(() => ({ toast: vi.fn(() => 1), dismiss: vi.fn(), updateToast: vi.fn(() => true) }))
vi.mock('../toasts', () => toasts)

import { openFromDrafts, startPopoutEvents } from './actions'
import { allSessions, type ComposeSession } from './sessions'

const draft = { accountId: 'a', mailbox: 'Drafts', uid: 7 } as MessageSummary
let receive: (m: unknown) => void

beforeAll(() => {
  api.onPopoutMessage.mockImplementation((cb) => {
    receive = cb
    return () => {}
  })
  startPopoutEvents()
})
beforeEach(() => vi.clearAllMocks())

it('brings the pop-out forward instead of opening its draft a second time', async () => {
  api.focusPopoutDraft.mockResolvedValue(true)
  await openFromDrafts(draft)
  expect(api.focusPopoutDraft).toHaveBeenCalledWith('a', 7)
  expect(api.openDraft).not.toHaveBeenCalled()
  expect(allSessions()).toHaveLength(0)
})

it('opens a window again on Undo send of a message sent from a pop-out', async () => {
  api.cancelScheduled.mockResolvedValue({})
  api.openComposeWindow.mockResolvedValue(undefined)
  const session = { id: 's1', accountId: 'a', subject: 'Hi', dirty: false } as ComposeSession
  receive({ type: 'queued', accountId: 'a', session, queued: { id: 'q1', sendAt: new Date(Date.now() + 10_000).toISOString() } })
  const [[sending]] = toasts.toast.mock.calls as unknown as [[{ actions: { run: () => void }[] }]]
  sending.actions[0]!.run()
  await vi.waitFor(() => expect(toasts.toast).toHaveBeenCalledWith('Sending undone'))
  expect(api.openComposeWindow).toHaveBeenCalledWith({ session: { ...session, dirty: true }, unsaved: true })
  expect(allSessions()).toHaveLength(0)
})
