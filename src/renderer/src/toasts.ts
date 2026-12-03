import { useSyncExternalStore } from 'react'

export interface ToastAction {
  label: string
  run: () => void
}

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'error'
  actions: ToastAction[]
  /** What screen readers hear instead of `text`, so a countdown isn't announced every second. */
  spoken?: string
  /** Spinner before the text, e.g. while a message is being sent. */
  busy: boolean
  /** Milliseconds; 0 keeps it until dismissed or replaced. */
  duration: number
}

export type ToastInput =
  | string
  | {
      text: string
      tone?: Toast['tone']
      actions?: ToastAction[]
      spoken?: string
      busy?: boolean
      duration?: number
      /** Replaces the toast with this id, e.g. "Sending…" becoming "Message sent". */
      id?: number
    }

/** At most this many show at once; older ones drop off. */
const MAX_TOASTS = 3
const INFO_MS = 6000
const ERROR_MS = 10_000

let list: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const timers = new Map<number, number>()
const remaining = new Map<number, number>()
const started = new Map<number, number>()
let paused = false

function arm(item: Toast): void {
  if (item.duration <= 0 || paused) return
  const ms = remaining.get(item.id) ?? item.duration
  remaining.set(item.id, ms)
  started.set(item.id, Date.now())
  timers.set(item.id, window.setTimeout(() => dismiss(item.id), ms))
}

export function setToastsPaused(value: boolean): void {
  if (paused === value) return
  paused = value
  if (paused) {
    for (const [id, timer] of timers) {
      window.clearTimeout(timer)
      remaining.set(id, Math.max(0, (remaining.get(id) ?? 0) - (Date.now() - (started.get(id) ?? Date.now()))))
    }
    timers.clear()
  } else {
    for (const item of list) if (item.duration > 0) arm(item)
  }
}

const emit = () => listeners.forEach((l) => l())

/** Shows a notification at the bottom left and returns its id, for updating or dismissing it. */
export function toast(input: ToastInput): number {
  const t = typeof input === 'string' ? { text: input } : input
  const id = t.id ?? nextId++
  const tone = t.tone ?? 'info'
  const item: Toast = {
    id,
    text: t.text,
    tone,
    actions: t.actions ?? [],
    spoken: t.spoken,
    busy: t.busy ?? false,
    duration: t.duration ?? (tone === 'error' ? ERROR_MS : INFO_MS)
  }
  list = list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? item : x)) : [...list, item].slice(-MAX_TOASTS)
  window.clearTimeout(timers.get(id))
  timers.delete(id)
  remaining.delete(id)
  arm(item)
  emit()
  return id
}

/** Replaces a toast that is still showing. False, and nothing shown, once it was dismissed or dropped off. */
export function updateToast(id: number, input: Exclude<ToastInput, string>): boolean {
  if (!list.some((x) => x.id === id)) return false
  toast({ ...input, id })
  return true
}

export function dismiss(id: number): void {
  window.clearTimeout(timers.get(id))
  timers.delete(id)
  remaining.delete(id)
  started.delete(id)
  if (!list.some((x) => x.id === id)) return
  list = list.filter((x) => x.id !== id)
  emit()
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribe, () => list)
}
