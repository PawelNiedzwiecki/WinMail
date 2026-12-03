import { CircleAlert, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { dur, ease, exitTransition } from '../motion'
import { dismiss, setToastsPaused, useToasts } from '../toasts'
import { useEffect, useState } from 'react'

/** Notifications at the bottom left of the reading pane, newest at the bottom. Choosing an action also dismisses it. */
export function ToastStack() {
  const toasts = useToasts()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  // Dismissing the last toast from under the pointer sends no mouseleave or blur, which would pause every later one.
  useEffect(() => {
    if (toasts.length) return
    setHovered(false)
    setFocused(false)
  }, [toasts.length])
  useEffect(() => {
    const sync = () => setToastsPaused(hovered || focused || !document.hasFocus())
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => { window.removeEventListener('focus', sync); window.removeEventListener('blur', sync); document.removeEventListener('visibilitychange', sync) }
  }, [hovered, focused])
  // The region stays mounted so the last toast can animate out.
  return (
    <div className="toasts" role="region" aria-label="Notifications" aria-live="polite" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      <AnimatePresence initial={false} mode="popLayout">
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            // Enter, leave and reflow are driven here, so the CSS entrance is switched off.
            // Position only: a toast whose text changes ("Sending…" → "Sent") must not stretch.
            layout="position"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, x: 0, transition: { duration: dur.slow, ease: ease.out } }}
            exit={{ opacity: 0, x: -16, transition: exitTransition }}
            transition={{ layout: { duration: dur.base, ease: ease.out } }}
            style={{ animation: 'none' }}
            className={`toast${t.tone === 'error' ? ' is-error' : ''}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
          >
            {t.busy && <span className="spinner" />}
            {t.tone === 'error' && <CircleAlert size={16} className="toast-icon" aria-hidden />}
            <span className="toast-text" aria-hidden={t.spoken ? true : undefined}>{t.text}</span>
            {t.spoken && <span className="sr-only">{t.spoken}</span>}
            {t.actions.map((a) => (
              <button
                key={a.label}
                className="toast-action"
                onClick={() => {
                  dismiss(t.id)
                  a.run()
                }}
              >
                {a.label}
              </button>
            ))}
            <button className="toast-close" title="Dismiss" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              <X size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
