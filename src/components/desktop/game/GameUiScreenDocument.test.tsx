import { emptyScene } from '@/lib/defaults'
import { createGameUiScreen, createGameUiScreenElement, putGameUiScreenElement } from '@/lib/game/ui-screen'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { GameUiScreenCanvas } from './GameUiScreenCanvas'
import { GameUiScreenDocument } from './GameUiScreenDocument'
import { GameCompositionView } from '../GameCompositionView'
import { NumberField } from './GameInspectorInputs'

vi.mock('../GameCompositionView', () => ({ GameCompositionView: () => null }))

it('authors a new layer once and keeps the device and guides outside project history', () => {
  let screen = createGameUiScreen('hud', 'HUD', 'hud')
  const workspace = { current: null }
  let renderer!: ReactTestRenderer
  const edit: Parameters<typeof GameUiScreenDocument>[0]['onEdit'] = vi.fn((_label, update) => {
    screen = update(screen)
    renderer.update(render())
    return true
  })
  const render = () => <GameUiScreenDocument screen={screen} workspace={workspace} onEdit={edit} onClose={() => {}} />
  act(() => { renderer = create(render()) })
  expect(renderer.root.findAll(node => 'data-game-ui-screen-element' in node.props)).toHaveLength(0)

  act(() => renderer.root.findByProps({ 'data-game-ui-screen-add-text': '' }).props.onClick())
  expect(edit).toHaveBeenCalledTimes(1)
  expect(screen.elements).toHaveLength(1)
  const [layer] = screen.elements
  expect(renderer.root.findByProps({ 'data-game-ui-screen-element': layer.id }).props['data-selected']).toBe(true)
  const canvas = () => renderer.root.findByType(GameUiScreenCanvas)

  act(() => canvas().props.onPreview('9:16'))
  act(() => canvas().props.onGuides(false))
  expect(edit).toHaveBeenCalledTimes(1)
  expect(canvas().props.preview).toBe('9:16')
  expect(screen.display).toMatchObject({ width: 1920, height: 1080 })
  expect(renderer.root.findAllByProps({ 'data-game-ui-screen-safe-area': '' })).toHaveLength(0)
  act(() => renderer.unmount())
})

it('authors a Resume button through the screen command owner and keeps a retagged action repairable', () => {
  let screen = createGameUiScreen('pause-screen', 'Pause Menu', 'pause')
  let renderer!: ReactTestRenderer
  const edit: Parameters<typeof GameUiScreenDocument>[0]['onEdit'] = vi.fn((_label, update) => {
    screen = update(screen)
    renderer.update(render())
    return true
  })
  const render = () => <GameUiScreenDocument screen={screen} workspace={{ current: null }} onEdit={edit} onClose={() => {}} />
  act(() => { renderer = create(render()) })
  const button = (caption: string) => renderer.root.findAllByType('button').find(node => node.children.join('') === caption)!
  const field = (label: string) => renderer.root.findAllByType('label').find(node => node.findAllByType('span')
    .some(span => span.children.join('') === label))!
  const action = () => field('On activate').findByType('select')
  try {
    act(() => button('Add Button').props.onClick())
    expect(edit).toHaveBeenCalledTimes(1)
    expect(action().props['aria-invalid']).toBe(true)
    expect(action().findAllByType('option').map(option => option.props.value)).toEqual(['', 'resume'])
    act(() => action().props.onChange({ currentTarget: { value: 'resume' } }))
    expect(action().props['aria-invalid']).toBeUndefined()
    const accessibleName = () => field('Accessible name').findByType('input')
    act(() => accessibleName().props.onChange({ currentTarget: { value: 'Resume gameplay' } }))
    act(() => accessibleName().props.onBlur())
    const tabOrder = renderer.root.findAllByType(NumberField).find(node => node.props.label === 'Tab order')!
    act(() => tabOrder.props.onChange(4))
    expect(screen.elements).toMatchObject([{ kind: 'button', action: 'resume', accessibleName: 'Resume gameplay', tabOrder: 4 }])
    expect(edit).toHaveBeenCalledTimes(4)
    const artwork = renderer.root.findByProps({ 'data-game-ui-screen-element': screen.elements[0].id })
    expect(artwork.findByType('span').props['data-button-label']).toBe(true)

    act(() => button('Screen settings').props.onClick())
    act(() => field('Screen role').findByType('select').props.onChange({ currentTarget: { value: 'hud' } }))
    act(() => renderer.root.findByProps({ 'data-ui-hierarchy-id': screen.elements[0].id }).props.onClick())
    expect(action().props.value).toBe('resume')
    expect(action().props['aria-invalid']).toBe(true)
    expect(action().findAllByType('option').map(option => option.props.value)).toEqual(['', 'resume', 'pause'])
    act(() => action().props.onChange({ currentTarget: { value: 'pause' } }))
    expect(action().props['aria-invalid']).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})

it('wraps text at the authored width before a device Stretch scales the glyphs in X', () => {
  const screen = putGameUiScreenElement(
    createGameUiScreen('hud', 'HUD', 'hud', { width: 1080, height: 1080, scaling: 'stretch' }),
    createGameUiScreenElement('text', 'text'),
  )
  let renderer!: ReactTestRenderer
  const noop = () => {}
  act(() => {
    renderer = create(<GameUiScreenCanvas screen={screen} preview="9:16" guides={false}
      onPreview={noop} onGuides={noop} onSelect={noop} />)
  })
  const [text] = renderer.root.findByProps({ 'data-game-ui-screen-element': 'text' }).findAllByType('span')
  const style = text.props.style
  expect(Number.parseFloat(style.width)).toBeCloseTo(1920 / 1080 * 100)
  expect(Number.parseFloat(style.transform.slice('scaleX('.length))).toBeCloseTo(1080 / 1920)
  expect(Number.parseFloat(style.fontSize)).toBeCloseTo(28 * 1920 / 1080 / 1080 * 100)
  act(() => renderer.unmount())
})

it('binds authored layers by stable identity and samples health without recording preview changes', () => {
  let screen = createGameUiScreen('bound-hud', 'Bound HUD', 'hud')
  const source = { ...emptyScene(), parameters: [
    { id: 'opacity', name: 'Linked opacity', type: 'number' as const, defaultValue: .4 },
    { id: 'switch', name: 'Switch', type: 'boolean' as const, defaultValue: false },
  ] }
  const compositionSources = new Map([['artwork', source]])
  const compositions = [{ id: 'artwork', name: 'Health card artwork' }]
  const open = vi.fn()
  let renderer!: ReactTestRenderer
  const edit: Parameters<typeof GameUiScreenDocument>[0]['onEdit'] = vi.fn((_label, update) => {
    screen = update(screen)
    renderer.update(render())
    return true
  })
  const render = () => <GameUiScreenDocument screen={screen} workspace={{ current: null }}
    compositionSources={compositionSources} compositions={compositions} onOpenComposition={open} onEdit={edit} onClose={() => {}} />
  act(() => { renderer = create(render()) })
  const button = (caption: string) => renderer.root.findAllByType('button').find(node => node.children.join('') === caption)!
  const select = (label: string) => renderer.root.findAllByType('label')
    .find(node => node.findAllByType('span').some(span => span.children.join('') === label))!.findByType('select')
  const choose = (label: string, value: string) => act(() => select(label).props.onChange({ currentTarget: { value } }))
  const textArtwork = () => renderer.root.findByProps({ 'data-game-ui-screen-element': screen.elements[0].id }).findByType('span')
  const shapeFill = () => renderer.root.findAllByType('span').find(node => 'data-game-ui-screen-fill' in node.props)!
  const linked = () => renderer.root.findByType(GameCompositionView).props.sample.paramValues

  try {
    act(() => button('Add Text').props.onClick())
    choose('Text content source', 'player.health')
    act(() => button('Add Shape').props.onClick())
    choose('Shape fill source', 'player.health.ratio')
    act(() => button('Add 2D Source').props.onClick({ currentTarget: { focus: vi.fn() } }))
    choose('2D composition', 'artwork')
    act(() => button('Add Layer').props.onClick())
    expect(select('Target parameter').findAllByType('option').map(option => option.props.value)).toEqual(['', 'opacity'])
    choose('Target parameter', 'opacity')

    expect(edit).toHaveBeenCalledTimes(6)
    expect(screen.elements).toMatchObject([
      { kind: 'text', text: 'New text', textBinding: 'player.health' },
      { kind: 'shape', fillBinding: 'player.health.ratio' },
      { kind: 'composition', compositionId: 'artwork', parameterBinding: { source: 'player.health.ratio', parameterId: 'opacity' } },
    ])
    expect(textArtwork().children).toEqual(['New text'])
    expect(shapeFill().props['data-game-ui-screen-fill']).toBe(1)
    expect(linked().get('opacity')).toBe(.4)

    const testData = renderer.root.findAllByType('label').find(node => node.children.includes(' Test data'))!.findByType('input')
    act(() => testData.props.onChange({ currentTarget: { checked: true } }))
    expect(textArtwork().children).toEqual(['85'])
    expect(shapeFill().props['data-game-ui-screen-fill']).toBe(.85)
    expect(linked().get('opacity')).toBe(.85)
    const health = renderer.root.findAllByType(NumberField).find(node => node.props.label === 'Preview health')!
    act(() => health.props.onChange(100))
    expect(textArtwork().children).toEqual(['100'])
    expect(shapeFill().props['data-game-ui-screen-fill']).toBe(1)
    expect(linked().get('opacity')).toBe(1)
    expect(source.parameters[0].defaultValue).toBe(.4)
    expect(edit).toHaveBeenCalledTimes(6)

    act(() => button('Open 2D Source').props.onClick())
    expect(open).toHaveBeenCalledExactlyOnceWith('artwork')
  } finally { act(() => renderer.unmount()) }
})

it('keeps valid authoring artwork while refusing canvases past the Game preview budget', () => {
  const source = emptyScene()
  const sources = new Map([
    ['full', { ...source, composition: { ...source.composition, width: 4096, height: 4096 } }],
    ['oversized', { ...source, composition: { ...source.composition, width: 5000, height: 240 } }],
  ])
  const elements = [
    createGameUiScreenElement('oversized', 'composition', 'oversized'),
    createGameUiScreenElement('first', 'composition', 'full'),
    createGameUiScreenElement('second', 'composition', 'full'),
    createGameUiScreenElement('text', 'text'),
  ]
  const screen = { ...createGameUiScreen('hud', 'HUD', 'hud'), elements }
  let renderer!: ReactTestRenderer
  const noop = () => {}
  act(() => {
    renderer = create(<GameUiScreenCanvas screen={screen} preview="design" compositionSources={sources} guides={false}
      onPreview={noop} onGuides={noop} onSelect={noop} />)
  })
  try {
    expect(renderer.root.findAllByType(GameCompositionView)).toHaveLength(1)
    const entries = renderer.root.findAllByType('span').filter(node => node.children.join('') === '2D preview unavailable')
    expect(entries.map(node => node.props.title)).toEqual([
      expect.stringContaining('canvas budget exceeded.'), expect.stringContaining('canvas budget exceeded.'),
    ])
    expect(renderer.root.findByProps({ 'data-game-ui-screen-element': 'text' }).findByType('span').children).toEqual(['New text'])
  } finally { act(() => renderer.unmount()) }
})
