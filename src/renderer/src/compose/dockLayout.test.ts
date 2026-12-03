import { describe, expect, it } from 'vitest'
import { BAR_W, CARD_W, EDGE, GAP, cardWidth, layoutDock, maxOpen, type DockItem } from './dockLayout'

const item = (id: string, openedAt: number, over: Partial<DockItem> = {}): DockItem => ({
  id,
  openedAt,
  activeAt: openedAt,
  minimized: false,
  ...over
})

describe('cardWidth and maxOpen', () => {
  it('narrows the card only when the window is too small for it', () => {
    expect(cardWidth(1280)).toBe(CARD_W)
    expect(cardWidth(400)).toBe(400 - 2 * EDGE)
  })

  it('fits 1 card at 900 px, 2 at 1280 and 3 at 1920, never none', () => {
    expect([900, 1280, 1920, 300].map(maxOpen)).toEqual([1, 2, 3, 1])
  })
})

describe('layoutDock', () => {
  const second = EDGE + CARD_W + GAP

  it('lays out nothing', () => {
    expect(layoutDock([], 1280)).toEqual({ right: {}, hidden: [], moreRight: null, cardWidth: CARD_W })
  })

  it('places cards from the right edge in the order they were opened, whatever was used last', () => {
    const layout = layoutDock([item('b', 2), item('a', 1, { activeAt: 9 })], 1280)
    expect(layout.right).toEqual({ a: EDGE, b: second })
    expect(layout.hidden).toEqual([])
    expect(layout.moreRight).toBeNull()
  })

  it('hides the least recently used cards behind the "+N" tab, most recent first', () => {
    const items = [item('a', 1, { activeAt: 10 }), item('b', 2), item('c', 3), item('d', 4)]
    const layout = layoutDock(items, 1280)
    expect(layout.right).toEqual({ a: EDGE, d: second })
    expect(layout.hidden).toEqual(['c', 'b'])
    expect(layout.moreRight).toBe(second + CARD_W + GAP)
  })

  it('takes less room for minimized cards', () => {
    const items = [item('a', 1, { minimized: true }), item('b', 2, { minimized: true }), item('c', 3)]
    const layout = layoutDock(items, 1280)
    expect(layout.right).toEqual({ a: EDGE, b: EDGE + BAR_W + GAP, c: EDGE + 2 * (BAR_W + GAP) })
    expect(layout.hidden).toEqual([])
  })

  it('always shows one card, however narrow the window', () => {
    const layout = layoutDock([item('a', 1), item('b', 2)], 400)
    expect(Object.keys(layout.right)).toEqual(['b'])
    expect(layout.hidden).toEqual(['a'])
    expect(layout.cardWidth).toBe(368)
  })
})
