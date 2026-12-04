import { Dialog } from './Dialog'

interface Props {
  count: number
  /** How many of the messages are already in the Bin, so Delete removes them for good. */
  forever?: number
  /** Empty Bin or Empty Junk: the folder's name and its account. Everything in it is deleted for good. */
  empty?: { folder: string; account: string }
  onConfirm: () => void
  onClose: () => void
}

/**
 * Asks before moving messages to the Bin, when Settings > Confirm before deleting is on, and always
 * before deleting messages that are already in the Bin (that cannot be undone).
 */
export function ConfirmDeleteDialog(p: Props) {
  const confirm = () => {
    p.onClose()
    p.onConfirm()
  }
  const forever = p.forever ?? 0
  const all = forever > 0 && forever === p.count
  const title = p.empty
    ? `Empty ${p.empty.folder}?`
    : all
    ? p.count === 1
      ? 'Delete forever?'
      : `Delete ${p.count} messages forever?`
    : p.count === 1
      ? 'Delete this message?'
      : `Delete ${p.count} messages?`
  const body = p.empty
    ? `Every message in ${p.empty.folder} (${p.empty.account}) will be deleted for good. This can’t be undone.`
    : all
    ? p.count === 1
      ? 'It is already in the Bin, so it will be deleted for good. This can’t be undone.'
      : 'They are already in the Bin, so they will be deleted for good. This can’t be undone.'
    : forever > 0
      ? `${forever} of them ${forever === 1 ? 'is' : 'are'} already in the Bin and will be deleted for good; the rest will be moved to the Bin. This can’t be undone.`
      : p.count === 1
        ? 'It will be moved to the Bin.'
        : 'They will be moved to the Bin.'
  return (
    <Dialog
      title={title}
      onClose={p.onClose}
      className="dialog-confirm"
      icon={
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
          <path d="M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14" />
          <path d="M10 11v5M14 11v5" />
        </svg>
      }
      footer={
        <>
          <button className="btn" onClick={p.onClose}>
            Cancel
          </button>
          <button className="btn btn-danger" autoFocus onClick={confirm}>
            {p.empty ? `Empty ${p.empty.folder}` : forever > 0 ? 'Delete forever' : 'Delete'}
          </button>
        </>
      }
    >
      <p>{body}</p>
    </Dialog>
  )
}
