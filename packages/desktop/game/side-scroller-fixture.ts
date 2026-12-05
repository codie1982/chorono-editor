import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { makeGameAnimationFixture } from '../../../src/lib/game/runtime/__tests__/gameAnimationFixture'
import type { ChronoScene } from '../../../src/lib/types'

/** Supply only editable 2D art. The native smoke creates its Game, grounded
 * Player, floor and Animation Controller through the ordinary editor UI. */
export function makeSideScrollerEditorFixture() {
  const { scene, ids } = makeGameAnimationFixture(false)
  const compositionId = 'side-scroller-art'
  const name = 'Locomotion clips'
  const jumpClip = 'jump-clip'
  const run = scene.timelines.find(timeline => timeline.id === ids.runClip)!
  const marker = { ...scene.layers[0], size: { width: 32, height: 30 } }
  const source: ChronoScene = { ...scene, composition: { ...scene.composition, id: name }, layers: [marker],
    timelines: [...scene.timelines, { ...run, id: jumpClip, durationMs: 80 }], stateMachines: [] }
  const initial = { ...initHistory(source), workspace2D: { activeId: compositionId, scenes: [{ id: compositionId }] } }
  return { project: makeSessionProject(initial, 'side-scroller-acceptance'), ids: { ...ids, compositionId, name, jumpClip } }
}
