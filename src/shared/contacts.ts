import type { Contact } from './types'

/** A contact with its weight: saved contacts, people you write to and people who write to you score differently. */
export interface ScoredContact extends Contact {
  score: number
}

/**
 * One entry per address (case-insensitive), scores added up and the first name kept, best first,
 * then by name. Addresses in `skip` (lower case) are left out.
 */
export function rankContacts(entries: ScoredContact[], skip: Set<string> = new Set()): Contact[] {
  const all = new Map<string, ScoredContact>()
  for (const e of entries) {
    const key = e.email.toLowerCase()
    if (skip.has(key)) continue
    const prev = all.get(key)
    if (prev) {
      prev.score += e.score
      prev.name ||= e.name
    } else all.set(key, { ...e })
  }
  return [...all.values()]
    .sort((a, b) => b.score - a.score || (a.name || a.email).localeCompare(b.name || b.email))
    .map(({ name, email }) => ({ name, email }))
}

export interface SuggestionSources {
  /** The From account's contacts, address book first so its names win. */
  from: ScoredContact[]
  /** Every other account's contacts. */
  others: ScoredContact[]
  /** The user's own addresses. */
  own: Contact[]
  /** Lower-case addresses removed from the From account's suggestions. */
  hidden: Set<string>
}

/**
 * Recipient suggestions in the order they're offered: the From account's contacts, then people
 * only the other accounts know, then the user's own addresses (marked `own`), so a match from
 * the account you write from always comes first and mailing yourself is the last resort.
 */
export function suggestionList({ from, others, own, hidden }: SuggestionSources): Contact[] {
  const ownKeys = new Set(own.map((c) => c.email.toLowerCase()))
  const skip = new Set([...hidden, ...ownKeys])
  const first = rankContacts(from, skip)
  for (const c of first) skip.add(c.email.toLowerCase())
  const second = rankContacts(others, skip)
  const seen = new Set(hidden)
  const mine: Contact[] = []
  for (const c of own) {
    const key = c.email.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    mine.push({ name: c.name, email: c.email, own: true })
  }
  return [...first, ...second, ...mine]
}
