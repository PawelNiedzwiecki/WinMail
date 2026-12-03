/** Marks a drag that carries messages, so only sidebar folders react to it. */
export const DRAG_TYPE = 'application/x-winmail-messages'

/** What follows the pointer while messages are dragged. */
export function setDragGhost(data: DataTransfer, n: number): void {
  const ghost = document.createElement('div')
  ghost.className = 'drag-ghost'
  ghost.textContent = n === 1 ? '1 message' : `${n} messages`
  document.body.appendChild(ghost)
  data.setDragImage(ghost, 12, 12)
  // The browser has taken its picture by the next tick.
  window.setTimeout(() => ghost.remove())
}
