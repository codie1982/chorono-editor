import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import type { SceneEntity } from '@/lib/game/types'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { createLayerSelection } from '@/lib/selection/layerSelection'
import { GameEmitterGizmos } from './GameEmitterGizmos'
import { GameViewportSettings, useGameViewportPreferences } from './GameViewportSettings'

afterEach(() => vi.unstubAllGlobals())

it('anchors the clickable icon at the Actor origin and projects the real composition emitter guide once', () => {
  const emitter = newParticleEmitterLayer()
  emitter.transform = { ...emitter.transform, x: 70, y: 35 }
  const data = emitter.particleEmitter!
  emitter.particleEmitter = { ...data, emitter: { ...data.emitter, shape: 'rectangle', area: { width: 24, height: 12 } },
    animation: { ...data.animation, positionOffset: { x: { min: 20, max: 20 }, y: { min: 0, max: 0 } } } }
  const scene = emptyScene()
  const source = { ...scene, composition: { ...scene.composition, width: 100, height: 60 }, layers: [emitter] }
  const actor: SceneEntity = { id: 'emitter', name: 'Embers', transform: { x: 200, y: 100, rotation: 90, scaleX: 2, scaleY: 1 },
    components: [{ id: 'visual', type: 'visual2d', compositionId: 'source', emitterLayerId: emitter.id }] }
  const player: SceneEntity = { ...actor, id: 'player', name: 'Player', components: [...actor.components,
    { id: 'motion', type: 'player2d', speed: 100 }] }
  const onSelect = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameEmitterGizmos actors={[actor, player]} selection={createLayerSelection([actor.id])}
    sources={new Map([['source', source]])} worldToFrame={new Matrix2D(2, 0, 0, 2, 10, 20)} frame={{ width: 800, height: 600 }}
    timeMs={0} onSelect={onSelect} />) })
  try {
    const badge = renderer.root.findByProps({ 'aria-label': 'Select emitter Embers' })
    expect(badge.props.style).toEqual({ left: 410, top: 220 })
    expect(renderer.root.findAllByProps({ 'aria-label': 'Select emitter Player' })).toHaveLength(1)
    const origin = renderer.root.findByType('circle')
    expect(origin.props.cx).toBeCloseTo(400)
    expect(origin.props.cy).toBeCloseTo(300)
    const firstCorner = renderer.root.findByType('polygon').props.points.split(' ')[0].split(',').map(Number)
    expect(firstCorner[0]).toBeCloseTo(412)
    expect(firstCorner[1]).toBeCloseTo(252)
    const direction = renderer.root.findByType('line')
    expect(direction.props.x2).toBeCloseTo(400)
    expect(direction.props.y2).toBeCloseTo(380)
    act(() => badge.props.onClick({ shiftKey: false, metaKey: true, ctrlKey: false }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('emitter', { additive: true, range: false })
  } finally { act(() => renderer.unmount()) }
})

/** Mount the real viewport preference hook and settings control without a native dialog. */
function SettingsHarness({ pane }: { pane: 'viewport' | 'preview' }) {
  const { preferences, setPreferences } = useGameViewportPreferences()
  return <GameViewportSettings pane={pane} preferences={preferences} onChange={setPreferences} onClose={() => {}}
    display={{ width: 1920, height: 1080, scaling: 'fit' }} projection="2d" />
}

it('defaults old workspace settings to visible emitters, remembers the hide action and leaves Play settings separate', () => {
  let saved = JSON.stringify({ projection: '2d', showGrid: false })
  vi.stubGlobal('window', { localStorage: { getItem: () => saved, setItem: (_key: string, next: string) => { saved = next } } })
  let renderer!: ReactTestRenderer
  const toggle = () => renderer.root.findAllByType('label')
    .find(node => node.children.join('').includes('Emitter Gizmos'))?.findByType('input')
  act(() => { renderer = create(<SettingsHarness pane="viewport" />) })
  try {
    expect(toggle()?.props.checked).toBe(true)
    act(() => toggle()!.props.onChange({ currentTarget: { checked: false } }))
    expect(toggle()?.props.checked).toBe(false)
    expect(JSON.parse(saved)).toMatchObject({ showEmitterGizmos: false, showGrid: false })
    act(() => { renderer.unmount(); renderer = create(<SettingsHarness pane="viewport" />) })
    expect(toggle()?.props.checked).toBe(false)
    act(() => renderer.update(<SettingsHarness pane="preview" />))
    expect(toggle()).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})

it('persists each Scene layer independently from the frame and hides the controls in Game Preview', () => {
  let saved = JSON.stringify({ showCameraFrame: true, showColliders: false })
  vi.stubGlobal('window', { localStorage: { getItem: () => saved, setItem: (_key: string, next: string) => { saved = next } } })
  let renderer!: ReactTestRenderer
  const labelInput = (label: string) => renderer.root.findAllByType('label')
    .find(node => node.children.some(child => typeof child === 'string' && child.trim() === label))?.findByType('input')
  const overlays = ['Actor Gizmos', 'Camera Gizmos', 'Light Gizmos']
  act(() => { renderer = create(<SettingsHarness pane="viewport" />) })
  try {
    for (const label of overlays) {
      expect(labelInput(label)?.props.checked).toBe(true)
      act(() => labelInput(label)!.props.onChange({ currentTarget: { checked: false } }))
    }
    expect(JSON.parse(saved)).toMatchObject({
      showActorGizmos: false, showCameraGizmos: false, showLightGizmos: false,
      showEmitterGizmos: true, showCameraFrame: true, showColliders: false,
    })
    act(() => { renderer.unmount(); renderer = create(<SettingsHarness pane="viewport" />) })
    for (const label of overlays) expect(labelInput(label)?.props.checked).toBe(false)
    act(() => renderer.update(<SettingsHarness pane="preview" />))
    for (const label of overlays) expect(labelInput(label)).toBeUndefined()
  } finally { act(() => renderer.unmount()) }
})
