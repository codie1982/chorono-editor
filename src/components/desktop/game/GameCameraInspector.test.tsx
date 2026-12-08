import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { Level, SceneEntity } from '@/lib/game/types'
import { GameCameraInspector } from './GameCameraInspector'
import { GameCameraSettings } from './GameCameraSettings'

const display = { width: 640, height: 360, scaling: 'fit' } as const
const actor: SceneEntity = { id: 'hero', name: 'Hero', definitionId: 'hero-definition',
  transform: { x: 100, y: 80, rotation: 0, scaleX: 1, scaleY: 1 }, components: [] }
const resolved: SceneEntity = { ...actor, components: [{ id: 'motion', type: 'player2d', speed: 80 }] }
const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [actor], spawns: [], exits: [],
  camera2d: { id: 'camera', name: 'Gate Camera', x: 150, y: 110, viewHeight: 160 } }

/** Run the Inspector using the normal level edit callback contract, retaining
 * the produced records and enabling assertions against stale callbacks. */
function mountInspector(initial: Level, actors: readonly SceneEntity[]) {
  let current = initial
  let renderer!: ReactTestRenderer
  const edit = vi.fn((_label: string, apply: (level: Level) => Level) => {
    const changed = apply(current)
    if (changed === current) return false
    current = changed
    renderer.update(element())
    return true
  })
  const element = () => <GameCameraInspector level={current} actors={actors} display={display}
    disabled={false} onEditLevel={edit} onBack={() => {}} />
  act(() => { renderer = create(element()) })
  const selector = (label: string) => renderer.root.findAllByType('label')
    .find(item => item.findAllByType('span').some(span => span.children.join('') === label))!.findByType('select')
  const choose = (label: string, value: string) => act(() => selector(label).props.onChange({ currentTarget: { value } }))
  const type = (label: string, value: string) => {
    const field = () => renderer.root.findAllByType('input').find(item => item.props['aria-label'] === label)!
    act(() => field().props.onChange({ currentTarget: { value } }))
    act(() => field().props.onBlur())
    act(() => field().props.onBlur())
  }
  return { renderer, record: () => current, edit, selector, choose, type }
}

it('authors a resolved Player target, projected follow fields and a world zone through one edit per commit', () => {
  const test = mountInspector({ ...level, profile: '2.5d' }, [resolved])
  try {
    expect(test.selector('Follow Target').findAllByType('option').map(option => option.props.value)).toEqual(['', actor.id])
    test.choose('Follow Target', actor.id)
    expect(test.record().camera2d?.follow).toEqual({ targetId: actor.id, deadZone: { x: 0, y: 0 }, smoothingSeconds: 0, bounds: { kind: 'level' } })
    test.type('Dead Zone X', '21.5')
    test.type('Smoothing', '0.22')
    test.choose('Camera Bounds', 'custom')
    expect(test.record().camera2d?.follow?.bounds).toEqual({ kind: 'custom', x: 0, y: 0, width: 640, height: 360 })
    test.type('Camera Zone Width', '560')
    test.type('Camera Zone X', '24')
    expect(test.record().camera2d?.follow).toEqual({ targetId: actor.id, deadZone: { x: 21.5, y: 0 }, smoothingSeconds: 0.22,
      bounds: { kind: 'custom', x: 24, y: 0, width: 560, height: 360 } })
    expect(test.edit).toHaveBeenCalledTimes(6)
    const replacement = { ...test.record(), camera2d: { ...test.record().camera2d!, id: 'replacement' } }
    expect(test.edit.mock.lastCall![1](replacement)).toBe(replacement)
    test.choose('Follow Target', '')
    expect(test.record().camera2d).not.toHaveProperty('follow')
  } finally { act(() => test.renderer.unmount()) }
})

it('keeps a missing target and out-of-level custom zone repairable and reports them in Settings', () => {
  const broken: Level = { ...level, camera2d: { ...level.camera2d!, follow: {
    targetId: 'missing', deadZone: { x: 28, y: 12 }, smoothingSeconds: 0.75, bounds: { kind: 'custom', x: 35, y: 0, width: 640, height: 360 },
  } } }
  const test = mountInspector(broken, [resolved])
  let settings!: ReactTestRenderer
  const renderSettings = () => <GameCameraSettings level={test.record()} actors={[resolved]} display={display} />
  try {
    expect(test.selector('Follow Target').props['aria-invalid']).toBe(true)
    expect(test.renderer.root.findAllByProps({ role: 'alert' })).not.toHaveLength(0)
    test.choose('Follow Target', actor.id)
    expect(test.selector('Follow Target').props['aria-invalid']).toBeUndefined()
    expect(test.renderer.root.findAllByProps({ role: 'alert' })).not.toHaveLength(0)
    test.type('Camera Zone X', '0')
    expect(test.renderer.root.findAllByProps({ role: 'alert' })).toHaveLength(0)
    act(() => { settings = create(renderSettings()) })
    const summary = settings.root.findByProps({ 'aria-label': 'Camera follow and bounds' })
    expect(summary.findAllByType('dd').map(field => field.children.join(''))).toEqual([
      'Level Camera2D · Next Play', 'Hero', 'Camera Zone', '0, 0 · 640 × 360 wu', '28 / 12 projected u', '0.75 s',
    ])
    test.choose('Camera Bounds', 'unbounded')
    expect(test.record().camera2d?.follow?.bounds).toEqual({ kind: 'unbounded' })
  } finally {
    act(() => { test.renderer.unmount(); settings?.unmount() })
  }
})
