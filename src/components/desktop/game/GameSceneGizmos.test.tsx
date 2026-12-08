import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { SceneEntity } from '@/lib/game/types'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { createLayerSelection } from '@/lib/selection/layerSelection'
import { GameSceneGizmos } from './GameSceneGizmos'

it('projects the selected light outline, dispatches distinct source controls and removes hidden targets', () => {
  const pose = { x: 120, y: 80, rotation: 45, scaleX: 3, scaleY: -2 }
  const light: SceneEntity = {
    id: 'light', name: 'Warm key', transform: pose,
    components: [{ id: 'point', type: 'light2d', radius: 24, intensity: 0.5, color: '#ffc678' }],
  }
  const geometry: SceneEntity = {
    id: 'door', name: 'Door', transform: { ...pose, x: 100 },
    components: [{ id: 'collider', type: 'boxCollider2d', width: 24, height: 60 },
      { id: 'trigger', type: 'trigger2d', width: 30, height: 60, priority: 0 }],
  }
  const offscreen: SceneEntity = {
    id: 'offscreen', name: 'Beyond the Scene view', transform: { ...pose, x: 2000 },
    components: [],
  }
  const onSelectActor = vi.fn()
  const onSelectSpawn = vi.fn()
  const onSelectRole = vi.fn()
  const props = {
    actors: [light, geometry, offscreen], spawns: [{ id: 'entry', name: 'Entrance', x: 80, y: 100 }],
    frame: { width: 800, height: 500 }, worldToFrame: new Matrix2D(2, 1, -2, 1, 230, 20),
    actorSelection: createLayerSelection([light.id]), spawnSelectedId: 'entry',
    showActorGizmos: true, showLightGizmos: true, showCollisionGizmos: true,
    onSelectActor, onSelectSpawn, onSelectRole,
  }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSceneGizmos {...props} />) })
  try {
    expect(renderer.root.findByProps({ 'data-game-light-guide': 'light' }).props).toMatchObject({
      cx: 120, cy: 80, r: 24, transform: 'matrix(2 1 -2 1 230 20)',
    })
    const button = (name: string) => renderer.root.findByProps({ 'aria-label': name })
    expect(button('Select spawn Entrance').props['aria-pressed']).toBe(true)
    expect(renderer.root.findAllByProps({ 'aria-label': 'Select actor Beyond the Scene view' })).toHaveLength(0)
    const click = { shiftKey: false, metaKey: false, ctrlKey: false }
    act(() => {
      button('Select spawn Entrance').props.onClick()
      button('Select light Warm key').props.onClick(click)
      button('Select actor Door').props.onClick({ ...click, shiftKey: true })
      button('Select collider Door').props.onClick(click)
      button('Select trigger Door').props.onClick(click)
    })
    expect(onSelectSpawn).toHaveBeenCalledExactlyOnceWith('entry')
    expect(onSelectActor).toHaveBeenCalledExactlyOnceWith(geometry.id, { range: true, additive: false })
    expect(onSelectRole.mock.calls).toEqual([['light', 'light2d'], ['door', 'boxCollider2d'], ['door', 'trigger2d']])
    act(() => renderer.update(<GameSceneGizmos {...props} showLightGizmos={false} showActorGizmos={false} />))
    expect(renderer.root.findAllByProps({ 'data-game-light-guide': 'light' })).toHaveLength(0)
    for (const name of ['Select light Warm key', 'Select spawn Entrance', 'Select actor Door']) {
      expect(renderer.root.findAllByProps({ 'aria-label': name })).toHaveLength(0)
    }
    expect(button('Select collider Door')).toBeDefined()
    expect(button('Select trigger Door')).toBeDefined()
    act(() => renderer.update(<GameSceneGizmos {...props} showCollisionGizmos={false} />))
    expect(renderer.root.findAllByProps({ 'aria-label': 'Select collider Door' })).toHaveLength(0)
    expect(renderer.root.findAllByProps({ 'aria-label': 'Select trigger Door' })).toHaveLength(0)
    expect(button('Select actor Door')).toBeDefined()
  } finally { act(() => renderer.unmount()) }
})
