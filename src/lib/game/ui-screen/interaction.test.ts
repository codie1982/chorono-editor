import { describe, expect, it } from 'vitest'
import { createEmptyGameProject } from '../project'
import type { EntityDefinition } from '../types'
import { assertGameProject } from '../validation'
import {
  createGameUiScreen, createGameUiScreenElement, createGameUiScreenVisualButton, describeGameHudScreenIssue,
  describeGameMainMenuScreenIssue, describeGamePauseScreenIssue, describeGameResultScreenIssue, gameUiScreenActionEnabled, gameUiScreenActionsForRole,
  gameUiScreenButtonLabel, resolveGameLoadingScreenForRun, resolveGameMainMenuScreenForRun, resolveGamePauseScreenForRun,
  resolveGameResultScreenForRun, resolveGameUiScreenButtons,
  resolveGameUiScreenVisualLink,
  type GameUiScreenButton,
} from './index'

const screen = {
  ...createGameUiScreen('pause-menu', 'Pause menu', 'pause', { width: 1000, height: 500, scaling: 'fit' }),
  safeArea: { left: .08, top: .1, right: .2, bottom: .15 },
}
const resume: GameUiScreenButton = {
  ...createGameUiScreenElement('resume', 'button'), text: 'Resume', action: 'resume',
}

describe('UI Screen Button authoring and admission', () => {
  it('round trips unbound and assigned controls while rejecting malformed typed values', () => {
    const source: unknown = JSON.parse(JSON.stringify({
      ...createEmptyGameProject(),
      uiScreens: [{ ...screen, elements: [resume, createGameUiScreenElement('draft', 'button')] }],
    }))
    assertGameProject(source)
    expect(source.uiScreens?.[0].elements).toEqual([resume, createGameUiScreenElement('draft', 'button')])
    for (const [button, issue] of [
      [{ ...resume, action: 'chooseLevel' }, 'action'],
      [{ ...resume, textColor: 'transparent' }, 'textColor'],
      [{ ...resume, accessibleName: 'Resume\u0007' }, 'accessibleName'],
      [{ ...resume, tabOrder: 0.5 }, 'tabOrder'],
      [{ ...resume, tabOrder: 101 }, 'tabOrder'],
      [{ ...resume, textBinding: 'player.health' }, 'textBinding'],
    ] as const) {
      expect(() => assertGameProject({ ...source, uiScreens: [{ ...screen, elements: [button] }] })).toThrow(`resume.${issue}`)
    }
  })

  it('identifies role, action, target and accessibility errors without making drafts unreadable', () => {
    const assigned = (button: GameUiScreenButton) => ({ ...screen, elements: [button] })
    expect(gameUiScreenActionsForRole('pause')).toEqual(['resume'])
    expect(gameUiScreenActionsForRole('hud')).toEqual(['pause'])
    expect(gameUiScreenActionsForRole('main-menu')).toEqual(['startGame', 'continueGame'])
    expect(gameUiScreenButtonLabel({ ...resume, text: ' Continue ', accessibleName: ' ' })).toBe('Continue')
    expect(gameUiScreenButtonLabel({ ...resume, text: '▶', accessibleName: ' Resume Game ' })).toBe('Resume Game')
    expect(resolveGamePauseScreenForRun(undefined, undefined, new Map())).toBeUndefined()
    expect(describeGamePauseScreenIssue('unknown', [screen], new Map())).toContain('UI Screen unknown is missing')
    expect(describeGamePauseScreenIssue(screen.id, [{ ...screen, role: 'hud' }], new Map())).toContain('must have the Pause role')
    for (const [button, issue] of [
      [{ ...resume, action: undefined }, 'Choose a Game Flow action'],
      [{ ...resume, action: 'pause' }, 'Game Flow action pause is unavailable'],
      [{ ...resume, text: '  ', accessibleName: '' }, 'Add button text or an accessible name'],
    ] as const) {
      const draft = assigned(button)
      expect(() => assertGameProject({ ...createEmptyGameProject(), uiScreens: [draft] })).not.toThrow()
      expect(describeGamePauseScreenIssue(screen.id, [draft], new Map())).toContain(`UI Screen pause-menu · Layer resume: ${issue}`)
    }
    for (const button of [{ ...resume, visible: false }, { ...resume, x: 2000 }]) {
      expect(describeGamePauseScreenIssue(screen.id, [assigned(button)], new Map()))
        .toBe('UI Screen pause-menu: Add a visible Resume button inside the Pause screen.')
    }
    const valid = assigned(resume)
    expect(resolveGamePauseScreenForRun(screen.id, [valid], new Map())).toBe(valid)
    expect(describeGameHudScreenIssue('hud', [{ ...valid, id: 'hud', role: 'hud' }], new Map()))
      .toContain('action resume is unavailable')
  })
})

it('allows cancellation during Loading and requires Result to offer a visible exit', () => {
  const sources = new Map()
  const loading = { ...createGameUiScreen('loading', 'Loading', 'loading'), elements: [
    { ...createGameUiScreenElement('cancel', 'button'), action: 'cancelLoad' as const },
  ] }
  const result = createGameUiScreen('result', 'Result', 'result')
  expect(resolveGameLoadingScreenForRun(loading.id, [loading], sources)).toBe(loading)
  expect(gameUiScreenActionEnabled('cancelLoad', { busy: true, canCancelLoad: true })).toBe(true)
  expect(gameUiScreenActionEnabled('cancelLoad', { busy: true })).toBe(false)
  expect(gameUiScreenActionEnabled('retryGame', { busy: true })).toBe(false)
  expect(describeGameResultScreenIssue(result.id, [result], sources)).toContain('Add a visible Retry or Main Menu button')
  for (const action of ['retryGame', 'mainMenu'] as const) {
    const withExit = { ...result, elements: [{ ...createGameUiScreenElement('exit', 'button'), action }] }
    expect(resolveGameResultScreenForRun(result.id, [withExit], sources)).toBe(withExit)
    expect(() => assertGameProject({ ...createEmptyGameProject(), uiScreens: [loading, withExit] })).not.toThrow()
  }
})

it('round trips separate menu actions with shared 2D artwork and checks launch and checkpoint availability', () => {
  const definition: EntityDefinition = { id: 'button-art', name: 'Artwork', revision: 1, components: [{
    id: 'motion-visual', type: 'visual2d', compositionId: 'motion', sourceLayerId: 'art',
  }] }
  const start = { ...createGameUiScreenVisualButton('start', definition, 'Start'), action: 'startGame' as const }
  const cont = { ...createGameUiScreenVisualButton('continue', definition, 'Continue'), y: 90, action: 'continueGame' as const }
  const menu = { ...createGameUiScreen('menu', 'Menu', 'main-menu'), elements: [start, cont] }
  const source: unknown = JSON.parse(JSON.stringify({ ...createEmptyGameProject(), definitions: [definition], uiScreens: [menu] }))
  assertGameProject(source)
  const restored = source.uiScreens![0]
  expect(restored.elements.map(element => resolveGameUiScreenVisualLink(element, source.definitions)))
    .toEqual(Array(2).fill({ compositionId: 'motion', layerId: 'art' }))
  expect(resolveGameUiScreenButtons(restored).map(({ element }) => element.action)).toEqual(['startGame', 'continueGame'])
  const sources = new Map([['motion', {}]])
  expect(resolveGameMainMenuScreenForRun(menu.id, source.uiScreens, sources, source.definitions)).toEqual(menu)
  expect(describeGameMainMenuScreenIssue(menu.id, [menu], sources)).toBe('UI Screen menu · Layer start: Game artwork button-art is missing.')
  expect(describeGameMainMenuScreenIssue(menu.id, [menu], new Map(), [definition])).toContain('2D composition motion is missing')
  expect(describeGameMainMenuScreenIssue(menu.id, [{ ...menu, elements: [cont] }], sources, [definition])).toContain('Add a visible Start Game button')
  expect(gameUiScreenActionEnabled('startGame')).toBe(true)
  expect(gameUiScreenActionEnabled('continueGame')).toBe(false)
  expect(gameUiScreenActionEnabled('continueGame', { canContinue: false })).toBe(false)
  expect(gameUiScreenActionEnabled('continueGame', { canContinue: true })).toBe(true)
  expect(gameUiScreenActionEnabled('continueGame', { canContinue: true, busy: true })).toBe(false)
})

describe('UI Screen Button device regions', () => {
  it('clips Fit against the painted artboard and preserves tab and paint order independently', () => {
    const edge = { ...resume, id: 'edge', x: -100, y: 12, width: 140, height: 60, tabOrder: 4 }
    const first = { ...resume, id: 'first', x: 10, tabOrder: 0 }
    const tie = { ...resume, id: 'tie', tabOrder: 4 }
    const source = {
      ...screen,
      elements: [
        edge, first, { ...resume, id: 'offscreen', x: 1200 }, { ...resume, id: 'hidden', visible: false }, tie,
      ],
    }
    const regions = resolveGameUiScreenButtons(source, { width: 500, height: 1000 })
    expect(regions.map(({ element, zIndex }) => [element.id, zIndex])).toEqual([['first', 2], ['edge', 1], ['tie', 5]])
    // CSS Fit is .5 with a 375px vertical letterbox. The 80px inset puts the
    // button left at -20 design px, clipped at x=0. Its other edge is x=120.
    expect(regions[1].bounds).toEqual({ x: 0, y: 406, width: 60, height: 30 })
  })

  it('clips Fill against the device instead of exposing a dead hit region outside the camera frame', () => {
    const source = {
      ...screen,
      display: { ...screen.display, scaling: 'fill' as const },
      elements: [
        { ...resume, x: -100, y: 12, width: 140, height: 60 },
        { ...resume, id: 'clipped', x: -260, width: 140 },
      ],
    }
    const regions = resolveGameUiScreenButtons(source, { width: 500, height: 1000 })
    expect(regions.map(({ element }) => element.id)).toEqual(['resume'])
    // Fill maps the central design interval [375, 625] to [0, 500]. The
    // button ends at design x=415, leaving only 40 design pixels visible.
    expect(regions[0].bounds).toEqual({ x: 0, y: 124, width: 80, height: 120 })
  })
})
