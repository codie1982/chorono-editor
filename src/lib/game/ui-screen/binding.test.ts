import { describe, expect, it } from 'vitest'
import type { SceneParameter } from '../../types'
import { GameSession } from '../runtime/GameSession'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'
import type { Level } from '../types'
import { assertGameProject } from '../validation'
import {
  createGameUiScreen, createGameUiScreenElement, describeGameHudCompositionIssue, describeGameHudScreenIssue,
  describeGameUiScreenElementIssue, gameUiScreenFill, gameUiScreenParameterCandidates, gameUiScreenParameterValues,
  gameUiScreenText, resolveGameHudForRun, resolveGameUiScreenForRun,
  resolveGameUiScreenLayout, sampleGameUiScreenHealth, sampleGameUiScreenValues,
} from './index'

const text = { ...createGameUiScreenElement('value', 'text'), text: 'Ready', textBinding: 'player.health' } as const
const shape = { ...createGameUiScreenElement('fill', 'shape'), width: 200, x: 12, anchorX: 'right',
  fillBinding: 'player.health.ratio' } as const
const composition = {
  ...createGameUiScreenElement('art', 'composition', 'linked-art'),
  parameterBinding: { source: 'player.health.ratio', parameterId: 'linked-opacity' },
} as const
const screen = { ...createGameUiScreen('test-hud', 'Test HUD', 'hud', { width: 1000, height: 500, scaling: 'fit' }),
  elements: [text, shape, composition] }
const opacity: SceneParameter = { id: 'linked-opacity', name: 'Linked opacity', type: 'number', defaultValue: 0.42 }
const compositions = new Map([['linked-art', { parameters: [opacity] }]])

describe('UI Screen data admission', () => {
  it('round trips stable links and keeps invalid typed targets out of source', () => {
    const source: unknown = JSON.parse(JSON.stringify({ version: 1, games: [], definitions: [], levels: [], uiScreens: [screen] }))
    assertGameProject(source)
    expect(source.uiScreens?.[0]).toEqual(screen)
    expect(resolveGameUiScreenForRun(screen.id, source.uiScreens, compositions)).toBe(source.uiScreens?.[0])
    for (const [candidate, diagnostic] of [
      [{ ...text, textBinding: 'player.health.ratio' }, 'value.textBinding'],
      [{ ...shape, fillBinding: 'player.health' }, 'fill.fillBinding'],
      [{ ...shape, textBinding: 'player.health' }, 'fill.textBinding'],
      [{ ...composition, compositionId: '' }, 'art.compositionId'],
      [{ ...composition, parameterBinding: { source: 'player.health.ratio', parameterId: '' } }, 'art.parameterBinding'],
      [{ ...composition, parameterBinding: null }, 'art.parameterBinding'],
    ] as const) {
      expect(() => assertGameProject({ ...source, uiScreens: [{ ...screen, elements: [candidate] }] })).toThrow(diagnostic)
    }
  })

  it('shares stale and ambiguous target diagnostics with authoring while admitting renamed sources by ID', () => {
    expect(resolveGameUiScreenForRun(undefined, undefined, new Map())).toBeUndefined()
    expect(describeGameHudScreenIssue(screen.id, [], compositions)).toContain('UI Screen test-hud is missing')
    expect(describeGameHudScreenIssue(screen.id, [{ ...screen, role: 'pause' }], compositions)).toContain('must have the HUD role')
    expect(describeGameUiScreenElementIssue(screen.id, composition, new Map()))
      .toBe('UI Screen test-hud · Layer art: 2D composition linked-art is missing.')
    for (const params of [[], [{ ...opacity, type: 'boolean' as const, defaultValue: false }],
      [opacity, { ...opacity, name: 'Duplicated' }], [{ ...opacity, defaultValue: Infinity }]]) {
      const candidate = new Map([['linked-art', { parameters: params }]])
      expect(gameUiScreenParameterCandidates(candidate.get('linked-art'))).toEqual([])
      const issue = describeGameHudScreenIssue(screen.id, [screen], candidate)
      expect(issue).toMatch(/UI Screen test-hud · Layer art: .*linked-art.*linked-opacity/)
      expect(() => resolveGameUiScreenForRun(screen.id, [screen], candidate)).toThrow(issue)
    }
    expect(resolveGameUiScreenForRun(screen.id, [screen], new Map([['linked-art', {
      parameters: [{ ...opacity, name: 'Renamed', min: 0.1, max: 0.9 }],
    }]]))).toBe(screen)
  })
})

describe('Direct HUD composition', () => {
  const hudComposition = { compositionId: 'linked-art', parameterBinding: composition.parameterBinding }
  const settings = { ...DEFAULT_GAME_SETTINGS, display: { width: 240, height: 500, scaling: 'fill' } as const,
    hudScreenId: screen.id, hudComposition }
  const scene = { composition: { width: 360, height: 104 }, parameters: [opacity] }
  const hudSources = new Map([['linked-art', scene]])

  it('projects the full source canvas around its center across game aspects, including Fill crop', () => {
    const hud = resolveGameHudForRun(settings, [screen], hudSources)!
    expect(hud.display).toEqual({ width: 360, height: 104, scaling: 'fill' })
    expect(hud.elements).toHaveLength(1)
    const element = hud.elements[0]
    expect(element).toMatchObject({ kind: 'composition', compositionId: 'linked-art', anchorX: 'center', anchorY: 'center', safeArea: false,
      parameterBinding: hudComposition.parameterBinding })
    if (element.kind !== 'composition') throw new Error('Expected the original HUD artwork.')
    expect(gameUiScreenParameterValues(element, sampleGameUiScreenHealth(85))).toEqual(new Map([['linked-opacity', 0.85]]))
    const cropped = resolveGameUiScreenLayout(hud, settings.display)
    expect(cropped.placement.a).toBeCloseTo(500 / 104)
    expect(cropped.elements[0].bounds.x).toBeCloseTo(0)
    expect(cropped.elements[0].bounds).toMatchObject({ y: 0, width: 360, height: 104 })
    expect(cropped.safeArea.width).toBeLessThan(360)
    const resized = resolveGameHudForRun(settings, [screen], new Map([['linked-art', {
      ...scene, composition: { width: 200, height: 160 },
    }]]))!
    expect(resized.display).toEqual({ width: 200, height: 160, scaling: 'fill' })
    expect(resized.elements[0]).toMatchObject({ id: element.id, compositionId: 'linked-art' })
    expect(settings.hudComposition).toBe(hudComposition)
    expect(scene.parameters[0].defaultValue).toBe(0.42)
  })

  it('uses the saved HUD Screen when the direct link is cleared and reports invalid active links', () => {
    const withoutDirectLink = { ...settings, hudComposition: undefined }
    expect(resolveGameHudForRun(withoutDirectLink, [screen], hudSources)).toBe(screen)
    expect(resolveGameHudForRun(undefined, [screen], hudSources)).toBeUndefined()
    const missing = 'Game Settings · HUD composition: 2D composition linked-art is missing.'
    expect(describeGameHudCompositionIssue(hudComposition, new Map())).toBe(missing)
    expect(() => resolveGameHudForRun(settings, [screen], new Map())).toThrow(missing)
    for (const parameters of [[], [opacity, opacity], [{ ...opacity, type: 'boolean' as const, defaultValue: true }]]) {
      const invalid = new Map([['linked-art', { ...scene, parameters }]])
      expect(describeGameHudCompositionIssue(hudComposition, invalid)).toContain('Target linked-opacity is missing, ambiguous or incompatible.')
      expect(() => resolveGameHudForRun(settings, [screen], invalid)).toThrow('Game Settings · HUD composition:')
    }
    const invalidSize = new Map([['linked-art', { ...scene, composition: { width: 0, height: 104 } }]])
    expect(describeGameHudCompositionIssue(hudComposition, invalidSize)).toContain('Enter a width and height')
  })
})

describe('UI Screen data sampling', () => {
  it('applies separate text, fill and 2D values while preserving anchors and source defaults', () => {
    const values = sampleGameUiScreenHealth(85)
    expect(gameUiScreenText(text, values)).toBe('85')
    expect(gameUiScreenFill(shape, values)).toBe(0.85)
    expect(gameUiScreenParameterValues(composition, values)).toEqual(new Map([['linked-opacity', 0.85]]))
    const anchoredShape = resolveGameUiScreenLayout(screen).elements[1].bounds
    expect(anchoredShape).toEqual({ x: 738, y: 25, width: 200, height: 68 })
    expect(anchoredShape.width * gameUiScreenFill(shape, values)).toBe(170)
    expect(gameUiScreenFill(shape, sampleGameUiScreenHealth(100))).toBe(1)
    expect(gameUiScreenText(text, sampleGameUiScreenHealth(0))).toBe('0')
    expect(gameUiScreenFill(shape, sampleGameUiScreenHealth(0))).toBe(0)
    expect(gameUiScreenParameterValues(composition, sampleGameUiScreenHealth(0))?.get('linked-opacity')).toBe(0)
    expect(opacity.defaultValue).toBe(0.42)
  })

  it('reads controlled player health and uses authored values when a Level has no player', () => {
    const empty: Level = { id: 'test-level', name: 'Test Level', width: 240, height: 180, entities: [], spawns: [], exits: [] }
    const behavior = { initialHealth: 85, graphs: [], bindings: [] }
    const playerless = new GameSession(empty, behavior)
    const withPlayer = new GameSession({ ...empty, entities: [{
      id: 'player', name: 'Player', transform: { x: 100, y: 90, rotation: 0, scaleX: 1, scaleY: 1 },
      components: [{ id: 'movement', type: 'player2d', speed: 60 }, { id: 'body', type: 'boxCollider2d', width: 16, height: 16 }],
    }] }, behavior)
    try {
      expect(sampleGameUiScreenValues(withPlayer.step())).toEqual({ health: 85, healthRatio: 0.85 })
      const missing = sampleGameUiScreenValues(playerless.step())
      expect(gameUiScreenText(text, missing)).toBe('Ready')
      expect(gameUiScreenFill(shape, missing)).toBe(1)
      expect(gameUiScreenParameterValues(composition, missing)).toBeUndefined()
      expect(sampleGameUiScreenHealth(NaN)).toEqual({})
    } finally { withPlayer.stop(); playerless.stop() }
  })
})
