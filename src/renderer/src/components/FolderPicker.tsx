import { Folder } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import type { MailboxInfo } from '@shared/types'
import { FOLDER_ICONS } from '../folderIcons'
import { SHOWN, recentFolders } from '../recentFolders'
import { Dialog } from './Dialog'

interface Props {
  accountId: string
  mailboxes: MailboxInfo[]
  /** The folder the messages are in now; not offered. */
  current: string
  onPick: (path: string) => void
  onClose: () => void
}

/** "Move to…": every folder of the account, filtered as you type, with recent destinations on top. */
export function FolderPicker(p: Props) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [recentPaths] = useState(() => recentFolders(p.accountId))
  const { list, recent } = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const offered = p.mailboxes.filter((b) => b.path !== p.current && b.specialUse !== 'drafts' && b.specialUse !== 'snoozed')
    // While filtering, one flat list of matches.
    const recent = needle ? [] : recentPaths.flatMap((path) => offered.find((b) => b.path === path) ?? []).slice(0, SHOWN)
    const matches = needle
      ? offered.filter((b) => b.name.toLowerCase().includes(needle) || b.path.toLowerCase().includes(needle))
      : offered
    return { list: [...recent, ...matches], recent: recent.length }
  }, [p.mailboxes, p.current, q, recentPaths])

  const pick = (b: MailboxInfo | undefined) => {
    if (!b) return
    p.onClose()
    p.onPick(b.path)
  }

  return (
    <Dialog title="Move to" onClose={p.onClose} className="dialog-picker">
      <input
        className="dialog-filter"
        autoFocus
        placeholder="Find a folder"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((i) => Math.min(list.length - 1, i + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((i) => Math.max(0, i - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(list[active])
          }
        }}
      />
      <div className="picker-list" role="listbox">
        {list.map((b, i) => {
          const isRecent = i < recent
          const Icon = b.specialUse ? FOLDER_ICONS[b.specialUse] : Folder
          // A recent folder has no parent above it to say where it is, so it shows its path.
          const full = !!q || isRecent
          return (
            <Fragment key={`${isRecent ? 'recent:' : ''}${b.path}`}>
              {recent > 0 && (i === 0 || i === recent) && (
                <div className="picker-head" role="presentation">
                  {i === 0 ? 'Recent' : 'All folders'}
                </div>
              )}
              <button
                role="option"
                aria-selected={i === active}
                ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={`picker-item ${i === active ? 'is-active' : ''}`}
                style={{ paddingLeft: 10 + (full ? 0 : b.depth * 14) }}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(b)}
              >
                <Icon size={14} />
                <span>{full && !b.specialUse ? b.path : b.name}</span>
              </button>
            </Fragment>
          )
        })}
        {list.length === 0 && <div className="picker-empty">No matching folders</div>}
      </div>
    </Dialog>
  )
}
