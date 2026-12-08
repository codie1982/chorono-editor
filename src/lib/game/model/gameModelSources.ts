import { emptyScene } from '../../defaults'
import { modelAssetIds } from '../../model3d/content/modelContent'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import type { ProjectModelScene } from '../../model3d/source/projectModelScenes'
import { modelTextureAssetIds } from '../../model3d/texture/modelTextureSets'
import type { Model3DData } from '../../model3d/types'
import type { Asset, ChronoScene } from '../../types'
import type { GameModelLink, GameProjectSourceV1, GameVisual2D } from '../types'

/** Project 3D metre to Game planar design-unit scale. */
export const GAME_MODEL_UNITS_PER_METRE = 100
const MODEL_BOX_SIZE = 2 * GAME_MODEL_UNITS_PER_METRE

/** List individual Modeling records with persistent keys, including imported model instances. */
export function gameModelParts(scene: ProjectModelScene, assets: readonly Asset[]) {
  const { model3d, id: sceneId } = scene
  const part = (kind: NonNullable<GameModelLink['part']>['kind'], id: string, name: string) =>
    ({ name, link: { sceneId, part: { kind, id } } })
  const instances = model3d.content?.instances
  const primary = assets.find(asset => asset.id === model3d.assetId)
  const hasPrimary = primary?.type === 'model3d'
    && (primary.storage?.originalFileName ?? primary.name) !== 'Empty 3D Scene.gltf'
  return [
    ...(model3d.modeling?.objects.map(object => part('primitive', object.id, object.name)) ?? []),
    ...(model3d.shapes?.objects.map(object => part('shape', object.id, object.name)) ?? []),
    ...(instances ? Object.entries(instances).filter(([id]) => id !== 'primary' || hasPrimary)
      .map(([id, instance]) => part('instance', id, instance.name))
      : hasPrimary ? [part('instance', 'primary', primary.name)] : []),
  ]
}

/** Resolve by IDs against the current authoring records. Missing parts keep
 * their saved binding for repair. The projection keeps IDs and dependency keys,
 * and hides unrelated renderables without changing the Modeling document. */
export function resolveGameModel(scenes: readonly ProjectModelScene[], link: GameModelLink): { name: string; data: Model3DData } | undefined {
  const owner = scenes.find(scene => scene.id === link.sceneId)
  if (!owner) return
  const { part } = link
  if (!part) return { name: owner.name, data: { ...owner.model3d, boxView: undefined } }
  const source = owner.model3d
  const name = part.kind === 'primitive' ? source.modeling?.objects.find(object => object.id === part.id)?.name
    : part.kind === 'shape' ? source.shapes?.objects.find(shape => shape.id === part.id)?.name
      : source.content?.instances[part.id]?.name ?? (!source.content && part.id === 'primary' ? owner.name : undefined)
  if (!name) return
  return { name, data: { ...source, boxView: undefined,
    sceneObjects: undefined,
    modeling: source.modeling && { ...source.modeling, objects: source.modeling.objects.map(object =>
      part.kind === 'primitive' && object.id === part.id ? object : { ...object, renderable: false }) },
    shapes: source.shapes && { ...source.shapes, objects: source.shapes.objects.map(shape =>
      part.kind === 'shape' && shape.id === part.id ? shape : { ...shape, renderable: false }) },
    content: source.content && { ...source.content, instances: Object.fromEntries(Object.entries(source.content.instances).map(([id, instance]) =>
      [id, part.kind === 'instance' && part.id === id ? instance : { ...instance, renderable: false }])) },
  } }
}

/** Read linked model projections wherever Game stores reusable or local components. */
export function collectGameModelVisuals(project: GameProjectSourceV1 | null | undefined) {
  const visuals: (GameVisual2D & { readonly model: GameModelLink })[] = []
  for (const owner of [...(project?.definitions ?? []), ...(project?.definitions.flatMap(definition => definition.assembly?.members ?? []) ?? []),
    ...(project?.levels.flatMap(level => level.entities) ?? [])]) {
    for (const component of owner.components) if (component.type === 'visual2d' && component.model)
      visuals.push({ ...component, model: component.model })
  }
  return visuals
}

/** Derive boxed GPU visuals for 2D/2.5D Play and Player packaging. They hold the
 * model revision for the calling snapshot. 3D Scene uses the same model data
 * directly and places its mesh in a shared depth buffer. */
export function resolveGameModelVisuals(project: GameProjectSourceV1 | null | undefined, source: Pick<ChronoScene, 'projectModelScenes' | 'assets'>) {
  const visuals = new Map<string, ChronoScene>()
  for (const visual of collectGameModelVisuals(project)) {
    if (visuals.has(visual.compositionId)) continue
    const model = resolveGameModel(source.projectModelScenes ?? [], visual.model)
    if (!model) continue
    const dependencies = new Set([...modelAssetIds(model.data), ...modelTextureAssetIds(model.data, false)])
    const assets = source.assets.filter(asset => dependencies.has(asset.id))
    if (assets.length !== dependencies.size) continue
    const scene = emptyScene()
    const size = { width: MODEL_BOX_SIZE, height: MODEL_BOX_SIZE }
    const layer = newModelLayer('model', model.data.assetId, model.name)
    visuals.set(visual.compositionId, { ...scene, composition: { ...scene.composition, id: visual.compositionId, ...size },
      assets, layers: [{ ...layer, transform: { ...layer.transform, x: 0, y: 0 }, size, model3d: model.data }] })
  }
  return visuals
}
