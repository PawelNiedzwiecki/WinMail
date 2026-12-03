import { loadUi, saveUi } from './uiState'

/** Move to… and drag and drop remember where mail went, per account, on this PC. */
const KEY = 'winmail.recentFolders'
/** How many Move to… shows. */
export const SHOWN = 3
/** More than shown are kept, so the folder the messages are in can be left out. */
const KEPT = 6

type Recent = Record<string, string[]>

export function parseRecent(v: unknown): Recent | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>).flatMap(([id, list]) =>
      Array.isArray(list) ? [[id, list.filter((p): p is string => typeof p === 'string')]] : []
    )
  )
}

/** `path` moves to the front. */
export const addRecent = (list: string[], path: string): string[] => [path, ...list.filter((p) => p !== path)].slice(0, KEPT)

export const recentFolders = (accountId: string): string[] => loadUi(KEY, parseRecent)?.[accountId] ?? []

export function rememberFolder(accountId: string, path: string): void {
  const all = loadUi(KEY, parseRecent) ?? {}
  saveUi(KEY, { ...all, [accountId]: addRecent(all[accountId] ?? [], path) })
}
