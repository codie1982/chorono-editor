import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { createGameCollisionPreview, type GameCollisionPreviewShape } from '@/lib/game/collisionPreview'
import type { SceneEntity } from '@/lib/game/types'
import { GameCollisionPreview } from './GameCollisionPreview'

const box: GameCollisionPreviewShape = { id: 'box', type: 'boxCollider2d', width: 32, height: 24 }
const sensor: GameCollisionPreviewShape = { id: 'sensor', type: 'trigger2d', width: 64, height: 48, priority: 2 }
const actor: SceneEntity = {
  id: 'actor', name: 'Actor', transform: { x: 24, y: 16, rotation: 0, scaleX: 1, scaleY: 1 },
  components: [box],
}

it('keeps saved and selected Fit extents distinct and routes picks to the controlled shape list', () => {
  const onSelectRole = vi.fn()
  const saved = createGameCollisionPreview(actor, [box, sensor])
  const draft = createGameCollisionPreview(actor, [{ ...box, width: 40 }, sensor])
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameCollisionPreview saved={saved} draft={draft} showSaved showDraft
    selectedRole="boxCollider2d" fitRole="boxCollider2d" onSelectRole={onSelectRole} testSweep />) })
  try {
    const draftBox = renderer.root.findByProps({ 'data-game-collision-shape': 'box', 'data-layer': 'draft' })
    const savedBox = renderer.root.findByProps({ 'data-game-collision-shape': 'box', 'data-layer': 'saved' })
    expect(draftBox.props).toMatchObject({ 'data-fit': true, 'data-selected': true, 'data-world-width': 40 })
    expect(savedBox.props).toMatchObject({ 'data-fit': undefined, 'data-selected': undefined, 'data-world-width': 32 })
    expect(savedBox.props.onClick).toBeUndefined()
    act(() => draftBox.props.onClick())
    expect(onSelectRole).toHaveBeenCalledExactlyOnceWith('boxCollider2d')
    const probe = renderer.root.findByProps({ role: 'status', 'aria-label': 'Sweep result' })
    expect(probe.props).toMatchObject({ 'data-sweep-status': 'blocked', 'data-sensor-enters': 1, 'data-sensor-exits': 0 })
  } finally { act(() => renderer.unmount()) }
})

it('shows the Player-controlled Box extents with the controlled probe turned off', () => {
  const player: SceneEntity = { ...actor, components: [box, { id: 'motion', type: 'player2d', speed: 60 }] }
  const draft = createGameCollisionPreview(player, [box])
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameCollisionPreview draft={draft} showSaved={false} showDraft testSweep={false} />) })
  try {
    const overlay = renderer.root.findByProps({ 'data-game-collision-shape': 'box', 'data-layer': 'draft' })
    expect(overlay.props).toMatchObject({ 'data-world-width': 32, 'data-world-height': 24 })
    expect(renderer.root.findAllByProps({ 'aria-label': 'Sweep result' })).toHaveLength(0)
  } finally { act(() => renderer.unmount()) }
})
