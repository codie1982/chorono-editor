import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { Level, SceneEntity } from '@/lib/game/types'
import { GamePrefabFields } from './GamePrefabFields'

it('opens the Inspector creation dialog without forwarding the click as a Library folder', () => {
  const actor: SceneEntity = { id: 'gate', name: 'Gate', components: [],
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 } }
  const level: Level = { id: 'courtyard', name: 'Courtyard', width: 100, height: 100, entities: [actor], spawns: [], exits: [] }
  const createPrefab = vi.fn<(folder?: string) => void>()
  let view!: ReactTestRenderer
  act(() => { view = create(<GamePrefabFields entity={actor} level={level} disabled={false}
    source={{ version: 1, games: [], definitions: [], levels: [level] }} onCreatePrefab={createPrefab} onEdit={() => false} />) })
  try {
    act(() => view.root.findByType('button').props.onClick({ currentTarget: { value: '' } }))
    expect(createPrefab).toHaveBeenCalledWith()
  } finally { act(() => view.unmount()) }
})
