import { expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '../../defaults'
import type { ChronoScene, Layer } from '../../types'
import { replaceGameComponentField } from '../componentRegistry'
import { describeLevelIssues, resolveGameComponents } from '../project'
import type { GameComponent, GameProjectSourceV1, GameVisual2D } from '../types'
import { assertGameProject } from '../validation'
import { describeGameEmitterIssue, describeLevelEmitterIssues, gameParticleEmitterOptions } from './gameParticleEmitter'

/** Supply one stable source layer in a reusable composition. */
function sourceEmitter(id: string, mode: NonNullable<Layer['particleEmitter']>['mode'] = 'simple'): Layer {
  const layer = newParticleEmitterLayer()
  return { ...layer, id, name: id === 'spark' ? 'Warm sparks' : id, particleEmitter: { ...layer.particleEmitter!, mode } }
}

/** Produce a media-free source for analytical-only capability checks. */
function withLayers(...layers: Layer[]): ChronoScene {
  const scene = emptyScene()
  return { ...scene, composition: { ...scene.composition, id: 'effects' }, layers }
}

const link = { type: 'visual2d', id: 'effect-visual', compositionId: 'effects', emitterLayerId: 'spark' } as const

/** Keep the emitter on a reusable definition to exercise effective links. */
function fixture(visual: GameComponent = link): GameProjectSourceV1 {
  return {
    version: 1, games: [], definitions: [{ id: 'effect', name: 'Effect', revision: 1, components: [visual] }],
    levels: [{ id: 'yard', name: 'Yard', width: 600, height: 300, spawns: [], exits: [], entities: [{
      id: 'lantern', name: 'Lantern', definitionId: 'effect',
      transform: { x: 110, y: 80, rotation: 0, scaleX: 1, scaleY: 1 }, components: [],
    }] }],
  }
}

it('keeps authored layer order and resolves identity independently of layer labels', () => {
  const scene = withLayers(sourceEmitter('spark'), sourceEmitter('embers'))
  expect(gameParticleEmitterOptions(scene)).toEqual([{ id: 'spark', name: 'Warm sparks' }, { id: 'embers', name: 'embers' }])
  expect(describeGameEmitterIssue(link, scene)).toBeUndefined()
  scene.layers[0].name = 'Renamed sparks'
  expect(describeGameEmitterIssue(link, scene)).toBeUndefined()
  expect(gameParticleEmitterOptions(scene)[0]).toEqual({ id: 'spark', name: 'Renamed sparks' })
})

it.each(['flow', 'simulation'] as const)('rejects %s anywhere in the linked composition', mode => {
  const scene = withLayers(sourceEmitter('spark'), sourceEmitter('elsewhere', mode))
  expect(gameParticleEmitterOptions(scene)).toEqual([])
  expect(describeGameEmitterIssue(link, scene)).toContain(`Particle layer elsewhere (elsewhere) uses ${mode} mode`)
  const visual: GameVisual2D = { type: 'visual2d', compositionId: link.compositionId }
  expect(describeGameEmitterIssue(visual, scene)).toBeUndefined()
  expect(describeGameEmitterIssue(visual, undefined)).toBeUndefined()
})

it('diagnoses deleted layers, the wrong type and missing local geometry references', () => {
  const raw = sourceEmitter('spark')
  expect(describeGameEmitterIssue(link, withLayers({ ...raw, type: 'group', particleEmitter: undefined })))
    .toContain('missing Particle Emitter layer')
  const data = raw.particleEmitter!
  data.emitter = { ...data.emitter, shape: 'path', area: { pathLayerId: 'deleted-guide' } }
  expect(describeGameEmitterIssue(link, withLayers(raw))).toContain('missing path source (deleted-guide)')
  expect(gameParticleEmitterOptions(withLayers(raw))).toEqual([])
})

it('reports the exact Actor, component and source once for an effective broken link', () => {
  const project = fixture()
  const level = project.levels[0]
  const expected = 'Lantern (lantern) at effect-visual.emitterLayerId: Particle Emitter effects/spark: missing 2D composition.'
  expect(resolveGameComponents(level.entities[0], project.definitions[0])).toEqual([link])
  expect(describeLevelIssues(project, level, new Set(), new Map())).toEqual([expected])
  const effective = { ...level, entities: [{ ...level.entities[0], components: [link] }] }
  expect(describeLevelEmitterIssues(effective)).toEqual([expected])
  expect(describeLevelIssues(project, level, new Set(['effects']), new Map([['effects', withLayers(sourceEmitter('spark'))]]))).toEqual([])
})

it('preserves the source link during portable roundtrip and ordinary composition-field edits', () => {
  const restored: unknown = JSON.parse(JSON.stringify(fixture()))
  assertGameProject(restored)
  expect(restored.definitions[0].components[0]).toEqual(link)
  const edited = replaceGameComponentField([link], { field: 'visual2d.compositionId', value: 'new-effects' })
  expect(edited).toEqual([{ ...link, compositionId: 'new-effects' }])
  expect(() => assertGameProject(fixture({ ...link, emitterLayerId: 'unsafe/path' })))
    .toThrow('effect-visual.emitterLayerId')
  const ordinary = fixture({ id: link.id, type: 'visual2d', compositionId: link.compositionId })
  assertGameProject(ordinary)
  expect(describeLevelIssues(ordinary, ordinary.levels[0], new Set(), new Map())).toEqual(['Lantern: missing 2D composition.'])
})
