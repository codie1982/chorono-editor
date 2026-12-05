import { describe, expect, it } from 'vitest'
import { migrateDockLayout, migrateDesktopLayerDock } from './migrateDockLayout'
import { defaultLayout, findLeafOfPanel, isValidLayout } from './layoutOps'
import type { DockNode } from './types'

describe('retired settings panel migration', () => {
  it.each(['splineModeling', 'splineTools'])('renames legacy %s in place and preserves the active tab', legacyId => {
    const legacy: DockNode = { kind: 'leaf', id: 'custom', panels: ['assets', legacyId, 'properties'], activeIndex: 1, collapsed: true }
    const next = migrateDockLayout(legacy)
    expect(next).toEqual({ ...legacy, panels: ['assets', 'geometryEdit', 'properties'] })
    expect(migrateDockLayout(next)).toBe(next)
  })

  it('keeps an existing Edit tab and does not reopen one that was closed', () => {
    const mixed: DockNode = { kind: 'leaf', id: 'custom', panels: ['splineModeling', 'geometryEdit', 'assets'], activeIndex: 1 }
    expect(migrateDockLayout(mixed)).toEqual({ ...mixed, panels: ['geometryEdit', 'assets'], activeIndex: 0 })
    const closed: DockNode = { ...mixed, panels: ['assets'], activeIndex: 0 }
    expect(migrateDockLayout(closed)).toBe(closed)
  })

  it('removes only legacy Snap/Shortcuts while preserving active panels, ratios and closed state', () => {
    const tree: DockNode = { kind: 'split', id: 'custom', direction: 'h', ratio: .37, children: [
      { kind: 'leaf', id: 'main', panels: ['canvas', 'timeline'], activeIndex: 1 },
      { kind: 'leaf', id: 'right', panels: ['snap', 'shortcuts', 'properties', 'assets'], activeIndex: 2, collapsed: true },
    ] }
    const before = structuredClone(tree), next = migrateDockLayout(tree), leaf = findLeafOfPanel(next, 'properties')!
    expect(tree).toEqual(before); expect(next).toMatchObject({ id: 'custom', ratio: .37 })
    expect(leaf).toEqual({ ...before.children[1], panels: ['properties', 'assets'], activeIndex: 0 })
    expect(findLeafOfPanel(next, 'canvas')).toEqual(before.children[0])
    expect(findLeafOfPanel(next, 'snap')).toBeNull(); expect(findLeafOfPanel(next, 'shortcuts')).toBeNull()
    expect(isValidLayout(next, new Set(['canvas', 'timeline', 'properties', 'assets']))).toBe(true)
    expect(migrateDockLayout(next)).toBe(next)
  })
  it('collapses an emptied legacy leaf and preserves its sibling exactly', () => {
    const sibling = { kind: 'leaf' as const, id: 'main', panels: ['canvas'], activeIndex: 0 }
    const tree: DockNode = { kind: 'split', id: 'old', direction: 'v', ratio: .6, children: [sibling, { kind: 'leaf', id: 'retired', panels: ['snap', 'shortcuts'], activeIndex: 1 }] }
    expect(migrateDockLayout(tree)).toBe(sibling)
  })
  it('falls back to default only when retiring the last remaining panels', () => {
    expect(migrateDockLayout({ kind: 'leaf', id: 'old', panels: ['snap', 'shortcuts'], activeIndex: 0 })).toEqual(defaultLayout())
    const alreadyEmpty: DockNode = { kind: 'leaf', id: 'closed', panels: [], activeIndex: 0 }
    expect(migrateDockLayout(alreadyEmpty)).toBe(alreadyEmpty)
  })
})

describe('desktop layer dock migration', () => {
  it.each([1, 3])('merges the retired Modifiers tab into Edit and preserves focus from index %s', activeIndex => {
    const layout: DockNode = {
      kind: 'leaf', id: 'custom', panels: ['geometryEdit', 'geometryModifiers', 'properties', 'assets'], activeIndex, collapsed: true,
    }
    const migrated = migrateDockLayout(layout)
    expect(migrated).toEqual({
      ...layout, panels: ['geometryEdit', 'properties', 'assets'], activeIndex: activeIndex === 1 ? 0 : 2,
    })
    expect(migrateDockLayout(migrated)).toBe(migrated)
  })

  it('renames a legacy Modifiers-only dock to Edit in place', () => {
    const dock: DockNode = { kind: 'leaf', id: 'custom', panels: ['assets', 'geometryModifiers'], activeIndex: 1 }
    expect(migrateDockLayout(dock)).toEqual({ ...dock, panels: ['assets', 'geometryEdit'] })
  })

  it('removes the old layer tab and preserves its neighboring dock and ratios', () => {
    const tree: DockNode = { kind: 'split', id: 'custom', direction: 'h', ratio: .31, children: [
      { kind: 'leaf', id: 'left', panels: ['layers', 'sceneExplorer'], activeIndex: 0, collapsed: true },
      { kind: 'leaf', id: 'canvas', panels: ['canvas', 'timeline'], activeIndex: 0 },
    ] }
    const next = migrateDesktopLayerDock(tree)
    expect(next).toMatchObject({ id: 'custom', ratio: .31 })
    expect(findLeafOfPanel(next, 'layers')).toBeNull()
    expect(findLeafOfPanel(next, 'projectTree')).toEqual({ ...tree.children[0], panels: ['sceneExplorer', 'projectTree'] })
    expect(findLeafOfPanel(next, 'canvas')).toBe(tree.children[1])
    expect(migrateDesktopLayerDock(next)).toBe(next)
  })
})
