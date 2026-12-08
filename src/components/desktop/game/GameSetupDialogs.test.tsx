import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GameSettingsDialog } from './GameSettingsDialog'
import { GameSetupDialog } from './GameSetupDialog'
import { DEFAULT_GAME_HUD } from '@/lib/game/hud/gameHud'
import { DEFAULT_GAME_SETTINGS } from '@/lib/game/setup/gameSettings'
import type { GameDefinition, Level } from '@/lib/game/types'
import { createGameUiScreen, createGameUiScreenElement, type GameHudCompositionSource } from '@/lib/game/ui-screen'

beforeEach(() => vi.stubGlobal('document', { activeElement: null }))
afterEach(() => vi.unstubAllGlobals())

/** Mimic the browser's submitter and the form's invalid numeric field lookup. */
function submit(renderer: ReactTestRenderer, action?: 'apply' | 'save') {
  return renderer.root.findByType('form').props.onSubmit({
    preventDefault() {},
    nativeEvent: { submitter: action ? { getAttribute: () => action } : null },
    currentTarget: { querySelector: (selector: string) => {
      const group = selector.includes('data-game-build-number') ? 'data-game-build-number'
        : selector.includes('data-display-settings') ? 'data-display-settings'
          : selector.includes('data-game-input-settings') ? 'data-game-input-settings'
            : selector.includes('data-game-hud-settings') ? 'data-game-hud-settings' : undefined
      const scope = group ? renderer.root.findByProps({ [group]: true }) : renderer.root
      return scope.findAllByType('input').some(input => input.props['aria-label'] && input.props['aria-invalid'])
        ? { focus() {} } : null
    } },
  })
}

it('keeps wizard drafts local until review, rejects blank names, and creates the chosen preset once', () => {
  const createGame = vi.fn(), close = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSetupDialog onCreate={createGame} onClose={close} />) })
  try {
    const templates = renderer.root.findAllByType('input')
    expect(templates.filter(input => !input.props.disabled)).toHaveLength(3)
    act(() => templates[1].props.onChange())
    act(() => submit(renderer))
    const name = () => renderer.root.findAllByType('input').find(input => input.props.maxLength === 120)!
    act(() => name().props.onChange({ currentTarget: { value: ' ' } }))
    act(() => submit(renderer))
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('game name')
    act(() => name().props.onChange({ currentTarget: { value: ' Valley ' } }))
    const choose = (label: string, value: string) => act(() => renderer.root.findAllByType('label')
      .find(field => field.findAllByType('span').some(span => span.children.join('') === label))!
      .findByType('select').props.onChange({ currentTarget: { value } }))
    choose('Default level profile', '2.5d')
    choose('Resolution preset', 'portrait')
    choose('Input preset', 'keyboard-touch')
    act(() => submit(renderer))
    expect(createGame).not.toHaveBeenCalled()
    expect(renderer.root.findAllByType('dd').some(node => node.children.join('') === 'Keyboard + Touch')).toBe(true)
    act(() => submit(renderer))
    expect(createGame).toHaveBeenCalledExactlyOnceWith({
      name: 'Valley', template: 'top-down', buildProfile: 'web', defaultLevelProfile: '2.5d',
      display: { width: 1080, height: 1920, scaling: 'fit' },
      input: expect.objectContaining({ version: 1, devices: { keyboard: true, gamepad: false, touch: true } }),
    })
    expect(close).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('keeps device edits local and requires confirmation before moving a conflicting physical control', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id }
  const apply = vi.fn()
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} onApply={apply} onClose={vi.fn()} />) })
  const button = (label: string) => renderer.root.findAllByType('button')
    .find(node => node.props['aria-label'] === label || node.children.join('') === label)!
  const click = (label: string) => act(() => button(label).props.onClick({ currentTarget: { focus: vi.fn() } }))
  const key = (code: string, value: string) => act(() => renderer.root.findAllByType('p')
    .find(node => node.props.tabIndex === -1)!.props.onKeyDown({ code, key: value, nativeEvent: {}, preventDefault() {}, stopPropagation() {} }))
  try {
    click('Input')
    click('Customize controls')
    click('Change Interact binding E')
    key('KeyA', 'a')
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toBe('A is mapped to Move left. Move it to Interact?')
    click('Keep current binding')
    expect(button('Change Move left binding A')).toBeDefined()
    click('Change Interact binding E')
    key('KeyA', 'a')
    click('Replace binding')
    expect(button('Change Move left binding A')).toBeUndefined()
    expect(button('Change Interact binding A')).toBeDefined()
    click('Gamepad')
    const select = renderer.root.findByProps({ 'aria-label': 'Interact gamepad binding' })
    act(() => select.props.onChange({ currentTarget: { value: '1' } }))
    const sensitivity = renderer.root.findAllByType('input').find(node => node.props['aria-label'] === 'Sensitivity')!
    act(() => sensitivity.props.onChange({ currentTarget: { value: '12' } }))
    act(() => sensitivity.props.onBlur())
    expect(apply).not.toHaveBeenCalled()
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).not.toHaveBeenCalled()
    act(() => sensitivity.props.onChange({ currentTarget: { value: '2.2' } }))
    act(() => sensitivity.props.onBlur())
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].settings.input).toMatchObject({
      keyboard: { 'move-left': ['ArrowLeft'], interact: ['KeyA'] }, gamepad: { sensitivity: 2.2, buttons: { interact: 1 } },
    })
  } finally { act(() => renderer.unmount()) }
})

it('searches settings, keeps invalid numeric drafts across navigation, and retries a failed save without applying twice', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'valley', name: 'Valley', levelIds: ['yard'], entryLevelId: 'yard' }
  const apply = vi.fn(), save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true), close = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} onApply={apply} onSave={save} onClose={close} />) })
  try {
    const search = (value: string) => act(() => renderer.root.findByProps({ type: 'search' }).props.onChange({ currentTarget: { value } }))
    const section = (label: string) => renderer.root.findByProps({ 'aria-label': label, hidden: false })
    search('support url')
    const support = () => section('General').findAllByType('label')
      .find(label => label.findAllByType('span').some(span => span.children.join('') === 'Support URL'))!.findByType('input')
    act(() => support().props.onChange({ currentTarget: { value: 'file:///support' } }))
    await act(async () => { await submit(renderer, 'save') })
    expect(support().props['aria-invalid']).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    act(() => support().props.onChange({ currentTarget: { value: 'https://example.com/support' } }))
    search('resolution')
    const width = () => section('Display & Window').findAllByType('input').find(input => input.props['aria-label'] === 'Width (px)')!
    act(() => width().props.onChange({ currentTarget: { value: '0' } }))
    act(() => width().props.onBlur())
    search('runtime')
    expect(section('Startup & Flow')).toBeDefined()
    await act(async () => { await submit(renderer, 'save') })
    expect(section('Display & Window').findAllByProps({ role: 'alert' })
      .some(alert => alert.children.join('').includes('before applying'))).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    act(() => section('Display & Window').findAllByType('button').find(button => button.children.join('') === 'Reset display defaults')!.props.onClick())
    await act(async () => { await submit(renderer, 'save') })
    expect(close).not.toHaveBeenCalled()
    await act(async () => { await submit(renderer, 'save') })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].settings.metadata.support).toBe('https://example.com/support')
    expect(save).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('keeps the workspace level separate and only plays a saved EntryFlow', async () => {
  const yard: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const bridge: Level = { ...yard, id: 'bridge', name: 'Bridge' }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: ['yard', 'bridge'], entryLevelId: 'yard' }
  const apply = vi.fn(), onPlayFlow = vi.fn()
  const props = { levels: [yard, bridge], editorStartupLevelId: 'yard', onApply: apply, onPlayFlow, onClose: vi.fn() }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog {...props} game={game} />) })
  try {
    const button = (label: string) => renderer.root.findAllByType('button').find(item => item.children.join('') === label)!
    act(() => button('Startup & Flow').props.onClick())
    act(() => button('Create Entry Flow').props.onClick())
    expect(button('Play Flow').props.disabled).toBe(true)
    const startup = renderer.root.findByProps({ 'aria-label': 'Startup levels' })
    const [editorLevel, entryLevel] = startup.findAllByType('select')
    expect(editorLevel.props.value).toBe('yard')
    act(() => entryLevel.props.onChange({ currentTarget: { value: 'bridge' } }))
    expect(apply).not.toHaveBeenCalled()
    expect(button('Play Flow').props.disabled).toBe(true)
    await act(async () => { await submit(renderer, 'apply') })
    const [[draft, workspaceLevelId]] = apply.mock.calls
    expect(workspaceLevelId).toBe('yard')
    expect(draft.entryLevelId).toBe('bridge')
    expect(draft.entryFlow.loadLevel.levelId).toBe('bridge')
    expect(draft.settings.editorStartupLevelId).toBeUndefined()
    act(() => renderer.update(<GameSettingsDialog {...props} game={{ ...game, entryLevelId: 'bridge', entryFlow: draft.entryFlow }} />))
    expect(button('Play Flow').props.disabled).toBe(false)
    act(() => button('Play Flow').props.onClick())
    expect(onPlayFlow).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('authors active level physics and new-level defaults separately in Game Settings', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: ['yard'], entryLevelId: 'yard' }
  const apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} activeLevel={level}
    onApply={apply} onClose={vi.fn()} />) })
  const button = (label: string) => renderer.root.findAllByType('button').find(item => item.children.join('') === label)!
  const physics = () => renderer.root.findByProps({ 'aria-label': 'Physics & Collision', hidden: false })
  const select = (index: number, value: string) => act(() => physics().findAllByType('select')[index].props.onChange({ currentTarget: { value } }))
  const gravity = (label: string, value: string) => {
    const field = physics().findByProps({ 'aria-label': label })
    act(() => field.props.onChange({ currentTarget: { value } }))
    act(() => field.props.onBlur())
  }
  try {
    act(() => button('Physics & Collision').props.onClick())
    select(0, 'side-scroller')
    act(() => button('Revert changes').props.onClick())
    expect(physics().findAllByType('select').map(item => item.props.value)).toEqual(['top-down', 'top-down'])
    select(0, 'side-scroller')
    select(1, 'side-scroller')
    gravity('Gravity Y', '1300')
    gravity('Default gravity Y', '2100')
    expect(apply).not.toHaveBeenCalled()
    await act(async () => { await submit(renderer, 'apply') })
    const [draft] = apply.mock.calls[0]
    expect(draft.levelPhysics).toEqual({ levelId: 'yard', physics2d: { kind: 'side-scroller', gravityY: 1300, maxFallSpeed: 920 } })
    expect(draft.settings.defaultPhysics2d).toEqual({ kind: 'side-scroller', gravityY: 2100, maxFallSpeed: 920 })
    expect(level).not.toHaveProperty('physics2d')
  } finally { act(() => renderer.unmount()) }
})

it('shows the authored level camera coverage and uses the Scene shortcut for edits', () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [],
    camera2d: { id: 'camera', name: 'Bridge look', x: 265, y: 160, viewHeight: 180 } }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: ['yard'], entryLevelId: 'yard' }
  const onOpenCamera = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} activeLevel={level}
    onOpenCamera={onOpenCamera} onApply={vi.fn()} onClose={vi.fn()} />) })
  try {
    const button = (label: string) => renderer.root.findAllByType('button').find(item => item.children.join('') === label)!
    const version = renderer.root.findAllByType('input').find(item => item.props.value === '1.0.0')!
    act(() => version.props.onChange({ currentTarget: { value: '1.1.0' } }))
    act(() => button('Camera').props.onClick())
    const summary = renderer.root.findByProps({ 'aria-label': 'Runtime Camera2D' })
    expect(summary.findAllByType('dd').map(item => item.children.join(''))).toEqual(['Yard', 'Bridge look', 'Orthographic', '320 × 180 u'])
    expect(button('Edit Camera2D in Scene').props.disabled).toBe(true)
    act(() => button('Revert changes').props.onClick())
    expect(button('Edit Camera2D in Scene').props.disabled).toBe(false)
    act(() => button('Edit Camera2D in Scene').props.onClick())
    expect(onOpenCamera).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('previews the live HUD draft at the design size and opens the linked composition after Apply', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, initialHealth: 75, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id,
    settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 1080, height: 1920, scaling: 'fit' } } }
  const apply = vi.fn(), open = vi.fn(), render = vi.fn(() => <span>Linked artwork</span>)
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} activeLevel={level}
    hudCompositions={[{ id: 'health-art', name: 'Health artwork' }]} onOpenHudComposition={open} renderHudComposition={render}
    onApply={apply} onClose={vi.fn()} />) })
  const button = (label: string) => renderer.root.findAllByType('button').find(item => item.children.join('') === label)!
  const section = () => renderer.root.findByProps({ 'aria-label': 'Gameplay', hidden: false })
  const choose = (label: string, value: string) => act(() => section().findAllByType('label')
    .find(item => item.findAllByType('span').some(span => span.children.join('') === label))!
    .findByType('select').props.onChange({ currentTarget: { value } }))
  const number = (label: string, value: string) => {
    const find = () => section().findAllByType('input').find(item => item.props['aria-label'] === label)!
    act(() => find().props.onChange({ currentTarget: { value } }))
    act(() => find().props.onBlur())
  }
  try {
    act(() => button('Gameplay').props.onClick())
    expect(section().findAllByProps({ 'aria-label': 'HUD design preview' })).toHaveLength(0)
    act(() => section().findByProps({ type: 'checkbox' }).props.onChange({ currentTarget: { checked: true } }))
    act(() => section().findAllByType('input').find(item => item.props.maxLength === 48)!.props.onChange({ currentTarget: { value: 'Vitality' } }))
    choose('HUD composition', 'health-art')
    choose('Horizontal anchor', 'right')
    choose('Vertical anchor', 'bottom')
    number('Health width', '240')
    number('Health margin X', '20')
    number('Safe area right', '10')
    number('Safe area bottom', '5')
    const preview = section().findByProps({ 'aria-label': 'HUD design preview' })
    expect(preview.findByProps({ 'aria-label': 'Game HUD' }).props).toMatchObject({
      'data-game-hud-health': 75, 'data-game-hud-x': 712, 'data-game-hud-y': 1700, 'data-game-hud-width': 240,
    })
    expect(render).toHaveBeenLastCalledWith('health-art', 0)
    expect(button('Open Source').props.disabled).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    number('Safe area right', '21')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).not.toHaveBeenCalled()
    number('Safe area right', '10')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0].settings.hud).toMatchObject({ compositionId: 'health-art', safeArea: { right: 0.1, bottom: 0.05 },
      health: { label: 'Vitality', width: 240, anchorX: 'right', anchorY: 'bottom' } })
    expect(button('Open Source').props.disabled).toBe(false)
    act(() => button('Open Source').props.onClick())
    expect(open).toHaveBeenCalledExactlyOnceWith('health-art')
  } finally { act(() => renderer.unmount()) }
})

it('keeps a missing HUD composition repairable and can turn off the whole widget', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id,
    settings: { ...DEFAULT_GAME_SETTINGS, hud: { ...DEFAULT_GAME_HUD, compositionId: 'missing-art' } } }
  const apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} activeLevel={level} onApply={apply} onClose={vi.fn()} />) })
  try {
    act(() => renderer.root.findAllByType('button').find(item => item.children.join('') === 'Gameplay')!.props.onClick())
    const panel = renderer.root.findByProps({ 'aria-label': 'HUD source' })
    const select = panel.findByType('select')
    expect(select.props['aria-invalid']).toBe(true)
    act(() => select.props.onChange({ currentTarget: { value: '' } }))
    expect(panel.findByType('select').props['aria-invalid']).toBeUndefined()
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0].settings.hud).not.toHaveProperty('compositionId')
    act(() => panel.findByProps({ type: 'checkbox' }).props.onChange({ currentTarget: { checked: false } }))
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[1][0].settings.hud).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})

it('assigns a HUD by stable screen ID while preserving built-in settings for a later switch', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const hud = { ...DEFAULT_GAME_HUD, health: { ...DEFAULT_GAME_HUD.health, label: 'Vitality' } }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id,
    settings: { ...DEFAULT_GAME_SETTINGS, hud } }
  const screens = [createGameUiScreen('custom-hud', 'Custom HUD', 'hud'), createGameUiScreen('menu', 'Main Menu', 'main-menu')]
  const open = vi.fn(), apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} uiScreens={screens}
    onOpenUiScreen={open} onApply={apply} onClose={vi.fn()} />) })
  const button = (caption: string) => renderer.root.findAllByType('button').find(node => node.children.join('') === caption)!
  const screenSelect = () => renderer.root.findByProps({ 'aria-label': 'Game HUD selection' }).findByType('select')
  const choose = (value: string) => act(() => screenSelect().props.onChange({ currentTarget: { value } }))
  try {
    act(() => button('Gameplay').props.onClick())
    const builtInId = screenSelect().props.value
    expect(screenSelect().findAllByType('option').map(node => node.props.value)).toEqual(['', builtInId, 'custom-hud'])
    choose('custom-hud')
    expect(apply).not.toHaveBeenCalled()
    expect(button('Open UI Screen').props.disabled).toBe(true)
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0].settings).toMatchObject({ hud, hudScreenId: 'custom-hud' })
    const opener = {}
    act(() => button('Open UI Screen').props.onClick({ currentTarget: opener }))
    expect(open).toHaveBeenCalledExactlyOnceWith('custom-hud', opener)
    choose(builtInId)
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[1][0].settings).toMatchObject({ hud, hudScreenId: undefined })
    choose('')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[2][0].settings).toMatchObject({ hud: undefined, hudScreenId: undefined })
  } finally { act(() => renderer.unmount()) }
})

it('assigns a 2D Motion Graphics composition as the full HUD in one Apply and reopens the same source', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id,
    settings: { ...DEFAULT_GAME_SETTINGS, hud: DEFAULT_GAME_HUD, hudScreenId: 'old-screen' } }
  const uiScreenSources = new Map<string, GameHudCompositionSource>([['art', { composition: { width: 640, height: 360 }, parameters: [
    { id: 'ratio', name: 'Health ratio', type: 'number', defaultValue: 1 },
    { id: 'text', name: 'HUD title', type: 'string', defaultValue: 'Health' },
  ] }]])
  const open = vi.fn(), apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]}
    hudCompositions={[{ id: 'art', name: 'Player HUD' }]}
    uiScreens={[createGameUiScreen('old-screen', 'Old UI Screen', 'hud')]}
    uiScreenSources={uiScreenSources} onOpenHudComposition={open} onApply={apply} onClose={vi.fn()} />) })
  const button = (caption: string) => renderer.root.findAllByType('button').find(node => node.children.join('') === caption)!
  const select = (caption: string) => renderer.root.findAllByType('label')
    .find(node => node.findAllByType('span').some(span => span.children.join('') === caption))!.findByType('select')
  const choose = (caption: string, value: string) => act(() => select(caption).props.onChange({ currentTarget: { value } }))
  try {
    act(() => button('Gameplay').props.onClick())
    const option = select('HUD screen').findByProps({ label: '2D Motion Graphics' }).findByType('option')
    expect(option.children.join('')).toBe('Player HUD')
    choose('HUD screen', option.props.value)
    expect(select('HUD health parameter').findAllByType('option').map(node => node.props.value)).toEqual(['', 'ratio'])
    choose('HUD health parameter', 'ratio')
    expect(button('Open 2D Source').props.disabled).toBe(true)
    expect(renderer.root.findAllByProps({ 'aria-label': 'HUD design preview' })).toHaveLength(0)
    expect(apply).not.toHaveBeenCalled()
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].settings).toMatchObject({ hud: DEFAULT_GAME_HUD, hudScreenId: 'old-screen',
      hudComposition: { compositionId: 'art', parameterBinding: { source: 'player.health.ratio', parameterId: 'ratio' } } })
    act(() => button('Open 2D Source').props.onClick())
    expect(open).toHaveBeenCalledExactlyOnceWith('art')
    choose('HUD screen', '')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[1][0].settings.hudComposition).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})

it('keeps a stale numeric HUD binding visible and lets the user clear it', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id,
    settings: { ...DEFAULT_GAME_SETTINGS, hudComposition: { compositionId: 'art',
      parameterBinding: { source: 'player.health.ratio', parameterId: 'deleted' } } } }
  const apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} hudCompositions={[{ id: 'art', name: 'Player HUD' }]}
    uiScreenSources={new Map([['art', { composition: { width: 640, height: 360 } }]])} onApply={apply} onClose={vi.fn()} />) })
  try {
    act(() => renderer.root.findAllByType('button').find(button => button.children.join('') === 'Gameplay')!.props.onClick())
    const select = () => renderer.root.findAllByType('label')
      .find(node => node.findAllByType('span').some(span => span.children.join('') === 'HUD health parameter'))!.findByType('select')
    expect(select().props['aria-invalid']).toBe(true)
    expect(select().findByProps({ value: 'deleted', disabled: true })).toBeDefined()
    expect(renderer.root.findAllByProps({ role: 'status' }).some(node => node.children.join('').includes('deleted'))).toBe(true)
    act(() => select().props.onChange({ currentTarget: { value: '' } }))
    await act(async () => { await submit(renderer, 'apply') })
    expect(select().props['aria-invalid']).toBeUndefined()
    expect(apply.mock.calls[0][0].settings.hudComposition).toMatchObject({ compositionId: 'art', parameterBinding: undefined })
  } finally { act(() => renderer.unmount()) }
})

it('selects and reopens only eligible Pause screens and keeps invalid drafts repairable', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id }
  const valid = { ...createGameUiScreen('pause-valid', 'Pause Menu', 'pause'),
    elements: [{ ...createGameUiScreenElement('resume-button', 'button'), action: 'resume' as const }] }
  const screens = [valid, createGameUiScreen('pause-draft', 'Pause Draft', 'pause'), createGameUiScreen('hud', 'Custom HUD', 'hud')]
  const open = vi.fn(), apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} uiScreens={screens}
    onOpenUiScreen={open} onApply={apply} onClose={vi.fn()} />) })
  const button = (caption: string) => renderer.root.findAllByType('button').find(node => node.children.join('') === caption)!
  const screenSelect = () => renderer.root.findByProps({ 'aria-label': 'Game Pause selection' }).findByType('select')
  const choose = (value: string) => act(() => screenSelect().props.onChange({ currentTarget: { value } }))
  try {
    act(() => button('Gameplay').props.onClick())
    expect(screenSelect().findAllByType('option').map(node => node.props.value)).toEqual(['', 'pause-valid', 'pause-draft'])
    choose('pause-draft')
    expect(screenSelect().props['aria-invalid']).toBe(true)
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).not.toHaveBeenCalled()
    expect(renderer.root.findAllByProps({ role: 'alert' }).some(error => error.children.join('').includes('Resume'))).toBe(true)

    choose('pause-valid')
    expect(screenSelect().props['aria-invalid']).toBeUndefined()
    expect(button('Open Pause Screen').props.disabled).toBe(true)
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0].settings.pauseScreenId).toBe('pause-valid')
    const opener = {}
    act(() => button('Open Pause Screen').props.onClick({ currentTarget: opener }))
    expect(open).toHaveBeenCalledExactlyOnceWith('pause-valid', opener)
    choose('')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[1][0].settings.pauseScreenId).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})

it('assigns a Main Menu in Startup & Flow only after its Start action has been authored', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id }
  const valid = { ...createGameUiScreen('menu', 'Main Menu', 'main-menu'),
    elements: [{ ...createGameUiScreenElement('start', 'button'), action: 'startGame' as const }] }
  const draft = createGameUiScreen('draft', 'Empty Menu', 'main-menu')
  const apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]}
    uiScreens={[valid, draft, createGameUiScreen('pause', 'Pause', 'pause')]} onApply={apply} onClose={vi.fn()} />) })
  const menuSelect = () => renderer.root.findByProps({ 'aria-label': 'Game Main Menu selection' }).findByType('select')
  try {
    expect(menuSelect().findAllByType('option').map(option => option.props.value)).toEqual(['', 'menu', 'draft'])
    act(() => menuSelect().props.onChange({ currentTarget: { value: 'draft' } }))
    expect(menuSelect().props['aria-invalid']).toBe(true)
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).not.toHaveBeenCalled()
    act(() => menuSelect().props.onChange({ currentTarget: { value: 'menu' } }))
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0].settings.mainMenuScreenId).toBe('menu')
  } finally { act(() => renderer.unmount()) }
})

it('chooses Loading, Result and an explicit spawn as one saved Flow draft', async () => {
  const yard: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], exits: [],
    spawns: [{ id: 'yard-spawn', name: 'Courtyard', x: 40, y: 80 }] }
  const bridge: Level = { ...yard, id: 'bridge', name: 'Bridge', spawns: [{ id: 'high', name: 'High bridge', x: 25, y: 100 }] }
  const game: GameDefinition = { id: 'game', name: 'Game', levelIds: ['yard', 'bridge'], entryLevelId: 'yard' }
  const loading = createGameUiScreen('loading', 'Loading', 'loading')
  const draftResult = createGameUiScreen('draft-result', 'Draft Result', 'result')
  const result = { ...createGameUiScreen('result', 'Result', 'result'), elements: [
    { ...createGameUiScreenElement('retry', 'button'), action: 'retryGame' as const },
  ] }
  const apply = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[yard, bridge]}
    uiScreens={[loading, draftResult, result]} onApply={apply} onClose={vi.fn()} />) })
  const startup = () => renderer.root.findByProps({ 'aria-label': 'Startup levels' }).findAllByType('select')
  const screen = (role: string) => renderer.root.findByProps({ 'aria-label': `Game ${role} selection` }).findByType('select')
  const choose = (field: ReturnType<typeof screen>, value: string) => act(() => field.props.onChange({ currentTarget: { value } }))
  try {
    choose(startup()[2], 'yard-spawn')
    choose(startup()[1], 'bridge')
    expect(startup()[2].props.value).toBe('')
    expect(startup()[2].findAllByType('option').map(option => option.props.value)).toEqual(['', 'high'])
    choose(startup()[2], 'high')
    choose(screen('Loading'), 'loading')
    choose(screen('Result'), 'draft-result')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply).not.toHaveBeenCalled()
    choose(screen('Result'), 'result')
    await act(async () => { await submit(renderer, 'apply') })
    expect(apply.mock.calls[0][0]).toMatchObject({ entryLevelId: 'bridge',
      entryFlow: { loadLevel: { levelId: 'bridge', spawnId: 'high' } }, settings: { loadingScreenId: 'loading', resultScreenId: 'result' } })
  } finally { act(() => renderer.unmount()) }
})
