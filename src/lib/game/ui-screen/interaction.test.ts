import { describe, expect, it } from 'vitest'
import { createEmptyGameProject } from '../project'
import { assertGameProject } from '../validation'
import {
  createGameUiScreen, createGameUiScreenElement, describeGameHudScreenIssue, describeGamePauseScreenIssue,
  gameUiScreenActionsForRole, gameUiScreenButtonLabel, resolveGamePauseScreenForRun, resolveGameUiScreenButtons,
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
    expect(gameUiScreenActionsForRole('main-menu')).toEqual([])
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
