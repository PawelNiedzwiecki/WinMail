import { useEffect, type RefObject } from 'react'
import { useIsPresent } from 'motion/react'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const inertCounts = new WeakMap<Element, number>()

function setInert(el: Element, on: boolean) {
  const cur = inertCounts.get(el) ?? 0
  const next = Math.max(0, cur + (on ? 1 : -1))
  if (next === 0) {
    inertCounts.delete(el)
    ;(el as HTMLElement).inert = false
  } else {
    inertCounts.set(el, next)
    ;(el as HTMLElement).inert = true
  }
}

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  )
}

/**
 * Traps Tab focus inside a modal dialog, marks sibling app content inert while open,
 * and restores focus to the opener when the dialog closes.
 */
export function useModalDialog(ref: RefObject<HTMLElement | null>, active = true): void {
  const present = useIsPresent()
  const on = active && present

  useEffect(() => {
    const dialog = ref.current
    if (!on || !dialog) return

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const backdrop = dialog.closest('.modal-backdrop')
    const siblings: Element[] = []
    if (backdrop?.parentElement) {
      for (const child of Array.from(backdrop.parentElement.children)) {
        if (child !== backdrop) {
          siblings.push(child)
          setInert(child, true)
        }
      }
    }

    if (!dialog.contains(document.activeElement)) {
      const first = visibleFocusables(dialog)[0]
      ;(first ?? dialog).focus({ preventScroll: true })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return
      const items = visibleFocusables(dialog)
      if (items.length === 0) {
        e.preventDefault()
        dialog.focus()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const cur = document.activeElement
      if (e.shiftKey) {
        if (cur === first || !dialog.contains(cur)) {
          e.preventDefault()
          last.focus()
        }
      } else if (cur === last || !dialog.contains(cur)) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      for (const el of siblings) setInert(el, false)
      if (opener && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [ref, on])
}
