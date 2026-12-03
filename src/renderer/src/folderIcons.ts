import { AlarmClock, Archive, File, Flag, Inbox, Mails, Newspaper, Send, ShieldAlert, Trash2, type LucideIcon } from 'lucide-react'
import type { SpecialUse } from '@shared/types'

/** The icon of each special folder, in the sidebar and in Move to…. */
export const FOLDER_ICONS: Record<SpecialUse, LucideIcon> = {
  inbox: Inbox,
  drafts: File,
  sent: Send,
  junk: ShieldAlert,
  trash: Trash2,
  archive: Archive,
  all: Mails,
  flagged: Flag,
  snoozed: AlarmClock,
  newsletters: Newspaper
}
