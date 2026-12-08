import { expect, it } from 'vitest'
import { emptyScene, newSceneParameter, newTimeline } from '../defaults'
import type { ChronoScene, SMGuard } from '../types'
import { ChronoPlayer } from './ChronoPlayer'
import { assertPlaybackCompatibility, webPlaybackRequirements } from './PlaybackCompatibility'

/** Build a portable Web Player scene with one authored two-state transition. */
function scene(guard: SMGuard): ChronoScene {
  const source = emptyScene()
  const clip = newTimeline()
  return { ...source, timelines: [clip], parameters: [{ ...newSceneParameter('number'), id: guard.param, defaultValue: guard.value }],
    stateMachines: [{
      id: 'machine', name: 'Motion', initialStateId: 'idle',
      states: [{ id: 'idle', name: 'Idle', timelineId: clip.id }, { id: 'run', name: 'Run', timelineId: clip.id }],
      transitions: [{ id: 'start', from: 'idle', to: 'run', guard }],
    }],
  }
}

it.each(['>=', '<='] as const)('declares the inclusive guard requirement for %s and admits it in the current source player', op => {
  const source = scene({ param: 'speed', op, value: 10 })
  const playbackRequirements = webPlaybackRequirements(source)
  expect(playbackRequirements.features).toContain('state-machine-inclusive-guards')
  const portable = { ...source, playbackRequirements }
  const player = new ChronoPlayer(portable, null)
  player.tick(0)
  expect(player.smRuntimes.get('machine')?.currentStateId).toBe('run')
  player.destroy()
})

it('preserves existing requirements and continues rejecting unsupported external features', () => {
  const source = scene({ param: 'speed', op: '>', value: 10 })
  expect(webPlaybackRequirements(source).features).toEqual(['web-player-json'])
  expect(() => assertPlaybackCompatibility({
    playbackRequirements: { version: 1, features: ['state-machine-inclusive-guards', 'editable-poly-3d'] },
  })).toThrow('editable-poly-3d')
})
