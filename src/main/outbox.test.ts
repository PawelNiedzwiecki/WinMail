import { describe, expect, it, vi } from 'vitest'
import type { SendInput } from '../shared/types'
import type { MailService } from './mail'
import { Outbox } from './outbox'
import type { Scheduled, Store } from './store'

function setup(undoSendSec = 10) {
  let list: Scheduled[] = []
  const store = {
    outboxDir: '/nonexistent',
    listScheduled: () => list,
    setScheduled: (next: Scheduled[]) => (list = next),
    getSettings: () => ({ undoSendSec })
  } as unknown as Store
  const send = vi.fn(async () => '<id@x>')
  const events: unknown[] = []
  const outbox = new Outbox(store, { send } as unknown as MailService, () => {}, (e) => events.push(e))
  return { outbox, send, events, list: () => list }
}

const input = { accountId: 'a', to: 'anna@x.com', subject: 'Hi', text: 'Hello' } as SendInput

describe('Outbox.sendNow', () => {
  it('turns a scheduled message into an undo-send one, leaving the Scheduled list', async () => {
    vi.useFakeTimers()
    try {
      const { outbox, send, events, list } = setup(10)
      const info = await outbox.schedule(input, '2099-01-01T08:00:00.000Z')
      const now = Date.now()
      const q = outbox.sendNow(info.id)
      expect(q.id).toBe(info.id)
      expect(Date.parse(q.sendAt) - now).toBe(10_000)
      expect(outbox.list()).toEqual([])
      expect(list()[0]).toMatchObject({ kind: 'undo', sendAt: q.sendAt })
      await vi.advanceTimersByTimeAsync(10_000)
      expect(send).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
      await vi.waitFor(() => expect(events).toHaveLength(1))
      expect(events).toEqual([{ id: info.id, kind: 'undo', state: 'sent', messageId: '<id@x>' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('can still be taken back before it goes', async () => {
    vi.useFakeTimers()
    try {
      const { outbox, send } = setup(10)
      const info = await outbox.schedule(input, '2099-01-01T08:00:00.000Z')
      outbox.sendNow(info.id)
      expect(outbox.cancel(info.id)).toMatchObject({ subject: 'Hi' })
      await vi.advanceTimersByTimeAsync(20_000)
      expect(send).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses a message that is gone', () => {
    expect(() => setup().outbox.sendNow('nope')).toThrow(/already been sent/)
  })
})
