import { describe, expect, it } from 'vitest'
import { createEmptyGameProject } from '../project'
import { assertGameProject } from '../validation'
import { createGameUiScreen, createGameUiScreenElement, orderGameUiScreenElement,
  putGameUiScreen, putGameUiScreenElement, removeGameUiScreen, removeGameUiScreenElement, resolveGameUiScreenLayout } from './index'

describe('UI Screen source authoring', () => {
  it('creates a blank reusable document without rewriting old project records', () => {
    const legacy = { ...createEmptyGameProject(), libraryFolders: { 'composition/background': 'game/visuals' } }
    const screen = createGameUiScreen('pause-ui', 'Pause screen', 'pause')
    const source = putGameUiScreen(legacy, screen, 'game/ui/Overlays')
    expect(screen.elements).toEqual([])
    expect(source.libraryFolders).toEqual({ 'composition/background': 'game/visuals', 'ui-screen/pause-ui': 'game/ui/Overlays' })
    expect(source.levels).toBe(legacy.levels)
    expect(source.definitions).toBe(legacy.definitions)
    expect(putGameUiScreen(source, screen, 'game/ui/Overlays')).toBe(source)
    expect(removeGameUiScreen(source, 'missing-screen')).toBe(source)
    expect(removeGameUiScreen(source, 'pause-ui').libraryFolders).toEqual(legacy.libraryFolders)
    expect(legacy).not.toHaveProperty('uiScreens')
    expect(() => assertGameProject(legacy)).not.toThrow()
  })

  it('round trips layer edits, order and opaque extension data without aliasing earlier history', () => {
    const title = createGameUiScreenElement('title', 'text')
    const background = createGameUiScreenElement('background', 'shape')
    const before = {
      ...createGameUiScreen('menu', 'Main menu', 'main-menu', { width: 1080, height: 1920, scaling: 'fit' }),
      elements: [title],
      extension: { custom: 42 },
    }
    const added = putGameUiScreenElement(before, background)
    expect(added.elements.map(element => element.id)).toEqual(['title', 'background'])
    const edited = putGameUiScreenElement(added, { ...background, x: 12.5, color: '#000000' })
    const behind = orderGameUiScreenElement(edited, 'background', -1)
    expect(behind.elements.map(element => element.id)).toEqual(['background', 'title'])
    expect(behind.elements[0]).toMatchObject({ x: 12.5, color: '#000000' })
    expect(added.elements[1]).toBe(background)
    expect(before.elements).toEqual([title])
    expect(orderGameUiScreenElement(behind, 'background', -1)).toBe(behind)
    expect(putGameUiScreenElement(behind, title)).toBe(behind)
    expect(removeGameUiScreenElement(behind, 'unknown')).toBe(behind)
    expect(removeGameUiScreenElement(behind, 'title').elements).toEqual([behind.elements[0]])
    const reloaded: unknown = JSON.parse(JSON.stringify(putGameUiScreen(createEmptyGameProject(), behind, 'game/ui')))
    assertGameProject(reloaded)
    expect(reloaded.uiScreens).toEqual([behind])
  })

  it('rejects unsupported versions and fields, and duplicate screen or layer IDs', () => {
    const screen = createGameUiScreen('menu', 'Main menu', 'main-menu')
    const shape = createGameUiScreenElement('shape', 'shape')
    const source = createEmptyGameProject()
    for (const [record, issue] of [
      [{ ...screen, version: 2 }, 'version'],
      [{ ...screen, role: 'minimap' }, 'role'],
      [{ ...screen, display: { ...screen.display, width: 8193 } }, 'display'],
      [{ ...screen, safeArea: { ...screen.safeArea, right: 0.21 } }, 'safeArea'],
      [{ ...screen, elements: [shape, shape] }, 'duplicate UI Screen layer identity'],
      [{ ...screen, elements: [{ ...shape, anchorX: 'outside' }] }, 'anchor'],
      [{ ...screen, elements: [{ ...shape, width: 0 }] }, 'size'],
      [{ ...screen, elements: [{ ...shape, color: 'url(/asset)' }] }, 'color'],
      [{ ...screen, elements: [{ ...shape, shape: 'triangle' }] }, 'shape'],
    ] as const) {
      expect(() => assertGameProject({ ...source, uiScreens: [record] })).toThrow(issue)
    }
    expect(() => assertGameProject({ ...source, uiScreens: [screen, screen] })).toThrow('duplicate UI Screen identity')
    expect(() => putGameUiScreenElement(screen, { ...shape, y: Infinity })).toThrow('offset')
    expect(() => putGameUiScreen(source, screen, 'game/settings')).toThrow('editable Game folder')
    expect(source).not.toHaveProperty('uiScreens')
  })
})

describe('UI Screen device layout', () => {
  const screen = {
    ...createGameUiScreen('hud', 'HUD', 'hud', { width: 1000, height: 500, scaling: 'fit' }),
    safeArea: { top: 0.05, right: 0.2, bottom: 0.15, left: 0.1 },
    elements: [
      { ...createGameUiScreenElement('edge', 'shape'), x: 24, y: 20, width: 100, height: 80,
        anchorX: 'right', anchorY: 'bottom' },
      { ...createGameUiScreenElement('center', 'text'), x: 12, y: -10, width: 100, height: 40,
        anchorX: 'center', anchorY: 'center', safeArea: false, visible: false },
    ],
  } as const
  const portrait = { width: 500, height: 1000 }

  it('keeps design bounds through Fit letterboxing and preserves source visibility and order', () => {
    const design = resolveGameUiScreenLayout(screen)
    const fit = resolveGameUiScreenLayout(screen, portrait)
    expect(fit.placement.toArray()).toEqual([0.5, 0, 0, 0.5, 0, 375])
    expect(fit.safeArea).toEqual({ x: 100, y: 25, width: 700, height: 400 })
    expect(fit.elements).toEqual(design.elements)
    expect(fit.elements[0].bounds).toEqual({ x: 676, y: 325, width: 100, height: 80 })
    expect(fit.elements[1]).toEqual({ element: screen.elements[1], bounds: { x: 462, y: 220, width: 100, height: 40 } })
  })

  it('moves edge anchors into the visible Fill crop without rewriting sizes or source', () => {
    const fill = resolveGameUiScreenLayout({ ...screen, display: { ...screen.display, scaling: 'fill' } }, portrait)
    expect(fill.placement.toArray()).toEqual([2, 0, 0, 2, -750, 0])
    expect(fill.safeArea).toEqual({ x: 375, y: 25, width: 250, height: 400 })
    expect(fill.elements[0].bounds).toEqual({ x: 501, y: 325, width: 100, height: 80 })
    expect(fill.elements[1].bounds).toEqual({ x: 462, y: 220, width: 100, height: 40 })
    expect(screen.elements[0].x).toBe(24)
  })

  it('uses Stretch and Integer policies without changing authored design values', () => {
    const stretch = resolveGameUiScreenLayout({ ...screen, display: { ...screen.display, scaling: 'stretch' } }, portrait)
    expect(stretch.placement.toArray()).toEqual([0.5, 0, 0, 2, 0, 0])
    const integer = resolveGameUiScreenLayout({ ...screen, display: { ...screen.display, scaling: 'integer' } },
      { width: 2700, height: 1350 })
    expect(integer.placement.toArray()).toEqual([2, 0, 0, 2, 350, 175])
    expect(integer.elements[0].bounds).toEqual(stretch.elements[0].bounds)
    expect(() => resolveGameUiScreenLayout(screen, { width: 0, height: 500 })).toThrow(RangeError)
  })
})
