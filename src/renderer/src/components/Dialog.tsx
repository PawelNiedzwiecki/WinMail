import { motion } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { useModalDialog } from '../useModalDialog'
import { Backdrop, panelExit, useModalEscape } from './Backdrop'

interface Props {
  title: string
  onClose: () => void
  /** Extra class on the panel, for its width. */
  className?: string
  footer?: ReactNode
  /** Optional badge shown above the title (used by confirmation dialogs). */
  icon?: ReactNode
  children: ReactNode
}

/**
 * A small centered dialog: closes on Escape or a click outside. Render it inside
 * <AnimatePresence> for it to fade out on close.
 */
export function Dialog(p: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useModalEscape(p.onClose)
  useModalDialog(ref)
  return (
    <Backdrop onMouseDown={p.onClose}>
      <motion.div
        ref={ref}
        {...panelExit}
        className={`dialog ${p.className ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={p.title}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {p.icon && <div className="dialog-icon">{p.icon}</div>}
        <h2 className="dialog-title">{p.title}</h2>
        <div className="dialog-body">{p.children}</div>
        {p.footer && <div className="dialog-footer">{p.footer}</div>}
      </motion.div>
    </Backdrop>
  )
}
