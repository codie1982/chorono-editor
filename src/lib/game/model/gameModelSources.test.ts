import { expect, it } from 'vitest'
import { Group, Vector3 } from 'three'
import { Matrix2D } from '../../geometry/Matrix2D'
import { modelDefaults } from '../../model3d/source/modelDefaults'
import type { PrimitiveObject } from '../../model3d/modeling/poly/primitiveSource'
import type { ProjectModelScene } from '../../model3d/source/projectModelScenes'
import type { Asset } from '../../types'
import type { GameModelLink, GameProjectSourceV1, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { setGameFloorMatrix } from './GameSpatialScene'
import { gameModelKey, readGameModelKey } from './gameModelLink'
import { resolveGameModelVisuals } from './gameModelSources'

it('projects a revised shared Modeling part without rewriting portable Game Actors', () => {
  const model = { sceneId: 'source-scene', part: { kind: 'primitive', id: 'linked_part' } } satisfies GameModelLink
  const actor = (id: string, x: number, width: number): SceneEntity => ({
    id, name: id, transform: { x, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'visual', type: 'visual2d', compositionId: 'one_visual', model },
      { id: 'box', type: 'boxCollider2d', width, height: 32 }, { id: 'sensor', type: 'trigger2d', width: 60, height: 50, priority: width }],
  })
  const project: GameProjectSourceV1 = { version: 1, games: [], definitions: [], levels: [{
    id: 'level', name: 'Level', width: 600, height: 400, entities: [actor('Left', 70, 30), actor('Right', 400, 34)], spawns: [], exits: [],
  }] }
  const json = JSON.stringify(project)
  const modelAsset: Asset = { id: 'mesh', type: 'model3d', name: 'Model.gltf', url: 'blob:mesh' }
  const vector = { x: 0, y: 0, z: 0 }
  const primitive: PrimitiveObject = { id: 'linked_part', name: 'Frame', geometry: { kind: 'box', width: 1, height: 2, depth: 1 },
    position: vector, rotation: vector, scale: 1, color: '#cad3e1' }
  const other = { ...primitive, id: 'other' }
  const original: ProjectModelScene = { id: model.sceneId, name: 'Workshop', model3d: { ...modelDefaults(modelAsset.id), version: 4,
    modeling: { version: 1, objects: [primitive, other] } } }
  const edited = { ...original, model3d: { ...original.model3d, modeling: { ...original.model3d.modeling!,
    objects: [other, { ...primitive, name: 'Renamed', scale: 2 }] } } }
  const resolve = (scene: ProjectModelScene) => resolveGameModelVisuals(project, { projectModelScenes: [scene], assets: [modelAsset] })
  const prior = resolve(original)
  const next = resolve(edited)
  expect(prior.size).toBe(1)
  expect(next.size).toBe(1)
  expect(prior.get('one_visual')!.layers[0].model3d!.modeling!.objects[0]).toEqual(primitive)
  expect(next.get('one_visual')!.layers[0].model3d!.modeling!.objects).toEqual([
    { ...other, renderable: false }, { ...primitive, name: 'Renamed', scale: 2 },
  ])
  expect(JSON.stringify(project)).toBe(json)
  expect(() => assertGameProject(JSON.parse(json))).not.toThrow()
  expect(resolve({ ...original, id: 'another-scene' }).size).toBe(0)
  expect(readGameModelKey(gameModelKey(model))).toEqual(model)
  expect(readGameModelKey('["source-scene","invalid","linked_part"]')).toBeUndefined()
})

it('maps clockwise Game rotation and floor position to the Y-up renderer', () => {
  const node = new Group()
  setGameFloorMatrix(node, new Matrix2D(0, 2, -3, 0, 450, 725))
  expect(new Vector3(1, 4, 2).applyMatrix4(node.matrix).toArray()).toEqual([-1.5, 4, 9.25])
})
