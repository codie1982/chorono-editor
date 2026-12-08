import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { newGroupLayer } from '../../registry/definitions/scene/GroupDefinition'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { importedCompositionSource, publishExternal2DComposition, stageExternal2DComposition } from '../../editor/session/External2DComposition'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import { makeGameMultiIKFixture } from '../runtime/__tests__/gameIKFixture'
import { makeGameGripFixture } from '../runtime/__tests__/gameGripFixture'
import { gameIKActorSource, gameIKChains, setGameIKBindings } from './ikBinding'
import { gameIKPreviewSpace, gameIKPreviewTarget, sampleGameIKPreview } from './ikPreview'
import { gameIKBindings, type GameIKBinding, type GameIKMemberTarget } from './types'

/** Use the existing real two-link source and the same Handle source ID in
 * two independent doors. A 31 du local offset places the first goal in range. */
function fixture() {
  const { project, scene } = makeGameGripFixture()
  const level = project.levels[0]
  const binding: GameIKBinding & { target: GameIKMemberTarget } = { compositionId: 'player-rig', chain: gameIKChains(scene)[0].ref,
    target: { rootId: 'first', memberId: 'handle', offset: { x: -31, y: 0 } },
    goalWeight: 1, blendInMs: 120, blendOutMs: 160, reachThreshold: 6 }
  return { project, scene, level, binding }
}

it('previews the shared solver with a world-space handle and keeps the authored goal immutable', () => {
  const { scene, level, binding } = fixture()
  const space = gameIKPreviewSpace(level, 'player', scene)
  const target = gameIKPreviewTarget(level, space, binding.target)
  expect(target).toEqual({ x: 99, y: 64 })
  const preview = sampleGameIKPreview(scene, binding.chain, target, 1, 0, 'reach', space.compositionToWorld)
  expect(preview.diagnostic?.status).toBe('reached')
  expect(preview.worldDistance).toBeCloseTo(0, 8)
  expect(preview.sample.overrides.get('layers.target.transform.x')).toBe(98)
  const authored = sampleGameIKPreview(scene, binding.chain, undefined, 1, 0, '', space.compositionToWorld)
  expect(authored.diagnostic).toMatchObject({ composition: { target: { x: 106, y: 64 } } })
  expect(scene.layers.find(layer => layer.id === 'target')!.transform.x).toBe(106)
  const otherTarget = gameIKPreviewTarget(level, space, { ...binding.target, rootId: 'second' })
  expect(otherTarget.x - target.x).toBe(130)
  expect(sampleGameIKPreview(scene, binding.chain, otherTarget, 1, 0, '', space.compositionToWorld).diagnostic?.status).toBe('extended')
})

it('keeps a mirrored and rotated Actor goal aligned through its evaluated rig parent', () => {
  const { scene, level, binding } = fixture()
  const group = newGroupLayer()
  const parent = { ...group, id: 'torso-group', transform: { ...group.transform, x: 5, y: 0 } }
  const grouped = { ...scene, layers: [parent, ...scene.layers.map(layer => ({ ...layer, parentId: parent.id }))] }
  const mirrored = { ...level, entities: level.entities.map(actor => actor.id === 'player'
    ? { ...actor, transform: { ...actor.transform, rotation: 90, scaleX: -2, scaleY: .5 } } : actor) }
  const space = gameIKPreviewSpace(mirrored, 'player', grouped)
  const target = gameIKPreviewTarget(mirrored, space, { ...binding.target, offset: { x: -66, y: -70 } })
  expect(target.x).toBeCloseTo(99, 8)
  expect(target.y).toBeCloseTo(64, 8)
  const preview = sampleGameIKPreview(grouped, binding.chain, target, 1, 0, '', space.compositionToWorld)
  expect(preview.diagnostic?.status).toBe('reached')
  expect(preview.worldDistance).toBeCloseTo(0, 8)
})

it('stores one Actor edit, restores it by Undo and Redo, and preserves it through portable reopen and Reimport', async () => {
  const { project, scene, binding } = fixture()
  const origin = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Prepare project', () => project))
  const id = binding.compositionId
  const stage = (source: typeof scene) => stageExternal2DComposition(source, id, new AbortController().signal)
  const added = publishExternal2DComposition(origin, id, 'Rig.chorono.json', await stage(scene), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, id)!
  const bound = dispatchGameCommand(added, makeGameCommand('Bind IK', current =>
    setGameIKBindings(current!, 'level', 'player', previous, [binding], undefined, () => 'ik')))
  expect(bound.gameWorkspace?.past.length).toBe(added.gameWorkspace!.past.length + 1)
  const undone = stepGameHistory(bound, 'undo')
  expect(undone.gameWorkspace?.present).toEqual(added.gameWorkspace?.present)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toEqual(bound.gameWorkspace?.present)
  const reopen = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(bound, 'ik-binding-roundtrip')))).history
  expect(reopen.gameWorkspace?.present).toEqual(bound.gameWorkspace?.present)
  const candidate = await stage({ ...scene, layers: scene.layers.map(layer => ({ ...layer, name: layer.name + ' revised' })) })
  const refreshed = publishExternal2DComposition(bound, id, 'Rig revised.chorono.json', candidate, { previous })
  expect(refreshed.gameWorkspace).toBe(bound.gameWorkspace)
  const actor = refreshed.gameWorkspace!.present!.levels[0].entities.find(item => item.id === 'player')!
  expect(gameIKActorSource(refreshed.gameWorkspace!.present!, actor).controller).toEqual({ id: 'ik', type: 'ikController2d', binding })
  const incompatible = await stage({ ...scene, layers: scene.layers.map(layer => layer.id === binding.chain.upperId
    ? { ...layer, twoBoneIK2d: undefined } : layer) })
  expect(() => publishExternal2DComposition(refreshed, id, 'Broken Rig.chorono.json', incompatible, {
    previous: importedCompositionSource(refreshed, id)!,
  })).toThrow(/Player.*IK Controller.*chain.*missing/)
  expect(importedCompositionSource(refreshed, id)!.layers[0].name).toContain('revised')
})


it('saves both chains in one Undo entry and protects each independently on Reimport', async () => {
  const { project, scene, compositionId, handBinding, footBinding } = makeGameMultiIKFixture()
  const [level] = project.levels
  const unbound = { ...project, levels: [{ ...level, entities: level.entities.map(actor => ({
    ...actor, components: actor.components.filter(component => component.type !== 'ikController2d'),
  })) }] }
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Prepare multi-chain project', () => unbound))
  const stage = (source: typeof scene) => stageExternal2DComposition(source, compositionId, new AbortController().signal)
  const added = publishExternal2DComposition(initial, compositionId, 'Courier.json', await stage(scene), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, compositionId)!
  const bindings = [handBinding, footBinding]
  expect(() => setGameIKBindings(unbound, level.id, 'courier', previous, [handBinding, handBinding], undefined, () => 'ik'))
    .toThrow('duplicate 2D IK chain')
  const saved = dispatchGameCommand(added, makeGameCommand('Bind both chains', current =>
    setGameIKBindings(current!, level.id, 'courier', previous, bindings, undefined, () => 'ik')))
  const read = (history: typeof saved) => {
    const source = history.gameWorkspace!.present!
    return gameIKBindings(gameIKActorSource(source, source.levels[0].entities.find(actor => actor.id === 'courier')!).controller)
  }
  expect(read(saved)).toEqual(bindings)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(saved, 'multi-chain-ik')))).history
  expect(read(reopened)).toEqual(bindings)
  const undone = stepGameHistory(reopened, 'undo')
  expect(read(undone)).toEqual([])
  expect(read(stepGameHistory(undone, 'redo'))).toEqual(bindings)
  const replacement = await stage({ ...scene, layers: scene.layers.map(layer => layer.id === footBinding.chain.upperId
    ? { ...layer, twoBoneIK2d: undefined } : layer) })
  expect(() => publishExternal2DComposition(reopened, compositionId, 'Courier broken.json', replacement,
    { previous: importedCompositionSource(reopened, compositionId)! })).toThrow(/Courier.*IK Controller.*leg-upper/)
  expect(read(reopened)).toEqual(bindings)
})
