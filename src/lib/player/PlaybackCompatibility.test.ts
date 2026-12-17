import { expect, it } from 'vitest'
import { emptyScene, newBezierPathLayer, newBinding, newCircleLayer, newParameterWire, newPathStrokeLayer, newSceneParameter, newTimeline } from '../defaults'
import { OutputResources } from '../export/resources'
import { acquireSceneText } from '../export/text/TextOutput'
import { resolveDisplayTransform } from '../render/resolveDisplayTransform'
import type { ChronoScene, SMGuard } from '../types'
import { ChronoPlayer } from './ChronoPlayer'
import { assertPlaybackCompatibility, webPlaybackRequirements } from './PlaybackCompatibility'

it('retains the old path contract until an updated follower or a Path Stroke guide is needed', () => {
  const path = newBezierPathLayer(), stroke = newPathStrokeLayer(), ball = newCircleLayer()
  const source = { ...emptyScene(), layers: [ball, path, stroke] }
  ball.followPath = { pathLayerId: path.id, perpendicularOffset: 12, orientToPath: true }
  expect(webPlaybackRequirements(source).features).toEqual(['web-player-json'])
  for (const patch of [{ attachment: 'pivot' as const }, { offsetX: 0 }, { offsetY: -3 }, { orientToNormal: true }, { pathLayerId: stroke.id }]) {
    const follower = { ...ball, followPath: { ...ball.followPath, ...patch } }
    expect(webPlaybackRequirements({ layers: [follower, path, stroke] }).features).toContain('follow-path-v2')
  }
  stroke.pathRole = 'motion'
  expect(webPlaybackRequirements({ layers: [stroke] }).features).toContain('follow-path-v2')
})

it('declares offset drivers and references even when the follower omits both zero defaults', () => {
  const path = newBezierPathLayer(), ball = newCircleLayer(), timeline = newTimeline()
  ball.followPath = { pathLayerId: path.id }
  const layers = [path, ball]
  const ref = { layerId: ball.id, propertyPath: 'followPath.offsetY', valueType: 'number' as const }
  const binding = newBinding()
  binding.target = { type: 'layerProperty', layerId: ball.id, property: ref.propertyPath }
  const wire = newParameterWire({ source: ref, target: { ...ref, propertyPath: 'opacity' } })
  expect(webPlaybackRequirements({ layers, bindings: [binding] }).features).toContain('follow-path-v2')
  expect(webPlaybackRequirements({ layers, parameterWires: [wire] }).features).toContain('follow-path-v2')
  timeline.tracks = [{ target: 'layers.' + ball.id + '.' + ref.propertyPath, keyframes: [] }]
  expect(webPlaybackRequirements({ layers, timelines: [timeline] }).features).toContain('follow-path-v2')
  ball.propertyExpressions = { version: 1, fields: { opacity: {
    resultType: 'number', formula: 'dy', sources: { dy: ref }, timelineId: timeline.id,
  } } }
  expect(webPlaybackRequirements({ layers }).features).toContain('follow-path-v2')
})

it('plays the declared custom guide with keyed offsets locally and refuses incompatible legacy output', async () => {
  const path = newPathStrokeLayer(), ball = newCircleLayer(), timeline = newTimeline()
  path.pathStroke!.path = { shapeType: 'custom', customPath: 'M 0 0 L 100 0' }
  path.pathRole = 'motion'
  Object.assign(path.transform, { x: 10, y: 20 })
  Object.assign(ball.transform, { anchorX: 10, anchorY: 6 })
  ball.followPath = { pathLayerId: path.id, attachment: 'pivot', progress: .5, offsetY: 7, orientToPath: true, orientToNormal: true }
  timeline.tracks = [{ target: 'layers.' + ball.id + '.followPath.offsetX', keyframes: [
    { id: 'start', value: 0, timeMs: 0, easing: { type: 'linear' } },
    { id: 'end', value: -20, timeMs: 1000, easing: { type: 'linear' } },
  ] }]
  const source = { ...emptyScene(), layers: [path, ball], timelines: [timeline] }
  const resources = new OutputResources()
  try {
    const file = await acquireSceneText(source, 'web-player-json', {}, { resources })
    try {
      const output = JSON.parse(file.value.text)
      expect(output.playbackRequirements.features).toEqual(['web-player-json', 'follow-path-v2'])
      const player = new ChronoPlayer(output, null)
      try {
        const frame = player.tick(500)
        const position = resolveDisplayTransform(output.layers[1], output, 500, frame.overrides)
        expect(position.x).toBeCloseTo(40)
        expect(position.y).toBeCloseTo(21)
        expect(position.rotationDeg).toBeCloseTo(-90)
      } finally { player.destroy() }
    } finally { file.release() }
    for (const kind of ['runtime-json', 'legacy-runtime-json', 'html'] as const)
      await expect(acquireSceneText(source, kind, {}, { resources })).rejects.toThrow(/follow-path-v2/)
  } finally { resources.dispose() }
})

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
