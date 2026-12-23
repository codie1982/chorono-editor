import type { Asset, ChronoScene } from '../../types'
import { measureJson } from '../../format/json'
import { validateSceneJsonValue } from '../../format/scene/SceneJsonConverter'
import type { ModelInventory } from '../content/types'
import { modelTextureAssetIds } from '../texture/modelTextureSets'
import { modelTextureDocumentAssetIds } from '../texture/modelTextureDocument'
import { characterBakeSchedule } from './characterBakeSchedule'
import { helperIds } from '../face/helpers/source'
import { BAKED_TRANSFORM_STRIDE, CHARACTER_DECODER, HELPER_CHARACTER_DECODER, CHARACTER_SAMPLE_RATES, MAX_BAKED_CHARACTER_VALUES,
  bakedCharacterNodes, bakedCharacterSampleCount, bakedCharacterStride, type BakedCharacter } from './bakedCharacter'

export const CHARACTER_PACKAGE_FORMAT = 'chorono-character'
export const MAX_CHARACTER_PACKAGE_BYTES = 32 * 1024 ** 2

/** One original glTF revision with an editable scene and a separate solved
 * playback profile. Dense baked values live only in this interchange file,
 * never the project's clip, autosave or Undo records. */
export interface CharacterPackage {
  readonly format: typeof CHARACTER_PACKAGE_FORMAT
  readonly version: 1
  readonly decoder: typeof CHARACTER_DECODER | typeof HELPER_CHARACTER_DECODER
  readonly editable: ChronoScene
  readonly baked: BakedCharacter
}

function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value) }

/** Validate immutable package data before decoding any assets. Shape, source
 * references, sample budget and numeric row invariants fail as one package. */
export function validateCharacterPackage(value: unknown): CharacterPackage {
  measureJson(value, { maxBytes: MAX_CHARACTER_PACKAGE_BYTES, maxChars: MAX_CHARACTER_PACKAGE_BYTES, maxNodes: 700000 })
  if (!record(value) || Object.keys(value).length !== 5 || value.format !== CHARACTER_PACKAGE_FORMAT || value.version !== 1 || (value.decoder !== CHARACTER_DECODER && value.decoder !== HELPER_CHARACTER_DECODER))
    throw new Error('Unsupported Character Package version or decoder.')
  const scene = validateSceneJsonValue(value.editable, true)
  const model = scene.projectModelScenes?.[0]?.model3d
  if (!model || model.version < 3 || model.modeling?.objects.length || model.sceneObjects || scene.projectModelScenes?.length !== 1
    || scene.layers.length || scene.timelines.length || scene.bindings.length || scene.parameters.length || scene.triggers.length
    || !model.content?.instances.primary || Object.keys(model.content.instances).length !== 1)
    throw new Error('Character Package must contain one standalone editable character.')
  const assets = new Set([model.assetId, ...modelTextureAssetIds(model), ...Array.from(modelTextureDocumentAssetIds(model, scene.assets))])
  if (scene.assets.length !== assets.size || new Set(scene.assets.map(asset => asset.id)).size !== scene.assets.length || scene.assets.some(asset =>
    !assets.has(asset.id) || typeof asset.url !== 'string' || !/^data:[^,]*;base64,/.test(asset.url)))
    throw new Error('Character Package assets must be present, embedded and unique.')
  const baked = value.baked as BakedCharacter
  const channels = helperIds(model.content.instances.primary.face)
  const withFields = value.decoder === HELPER_CHARACTER_DECODER
  if (withFields !== Boolean(channels.length) || (withFields &&
      (!Array.isArray(baked?.helperIds) || baked.helperIds.length !== channels.length ||
       channels.some((id, i) => id !== baked.helperIds![i]))))
    throw Error('Baked helper channels do not match the editable character or decoder.')
  if (!record(baked) || Object.keys(baked).length !== (withFields ? 5 : 4) || baked.revision !== model.content.instances.primary.revision
    || !CHARACTER_SAMPLE_RATES.includes(baked.rate) || !Array.isArray(baked.nodes) || !Array.isArray(baked.clips)
    || !baked.nodes.length || baked.nodes.length > 4096)
    throw new Error('Invalid or stale baked character metadata.')
  const nodes = new Set<string>()
  for (const node of baked.nodes) {
    if (!record(node) || typeof node.id !== 'string' || Object.keys(node).length !== 2 || !/^n[0-9]+$/.test(node.id)
      || nodes.has(node.id)
      || typeof node.morphs !== 'number' || !Number.isInteger(node.morphs) || node.morphs < 0 || node.morphs > 4096)
      throw new Error('Invalid baked node or morph layout.')
    nodes.add(node.id)
  }
  // The editable node table stores sparse overrides. Baking samples the
  // complete decoded hierarchy, including ancestors with no authored edit.
  // IO checks the exact ordered layout against the revision on both paths.
  if (Object.keys(model.content.instances.primary.nodes).some(id=>!nodes.has(id)))
    throw Error('The baked character is missing an editable node.')
  const stride = bakedCharacterStride(baked.nodes, channels), schedule = characterBakeSchedule(model)
  if (baked.clips.length !== schedule.length) throw new Error('A baked clip is missing or does not match its editable source.')
  let count = 0
  for (let i = 0; i < schedule.length; i++) {
    const expected = schedule[i]
    const clip = baked.clips[i]
    if (!clip || Object.keys(clip).length !== 6 || clip.id !== expected.id || clip.name !== expected.name || clip.durationMs !== expected.durationMs
      || clip.loop !== expected.loop || clip.samples !== bakedCharacterSampleCount(clip.durationMs, baked.rate)
      || !Array.isArray(clip.values) || clip.values.length !== clip.samples * stride)
      throw new Error('A baked clip does not match its editable source or sample layout.')
    count += clip.values.length
    if (count > MAX_BAKED_CHARACTER_VALUES) throw new Error('Character bake exceeds the sample budget.')
    assertBakedRows(clip.values, baked)
  }
  return value as unknown as CharacterPackage
}

/** Verify decoded bytes by their revision and exact node/morph order before
 * handing the validated payload to any sampler or renderer. */
export function assertBakedCharacterInventory(baked: BakedCharacter, inventory: ModelInventory): void {
  const expected = bakedCharacterNodes(inventory)
  if (baked.revision !== inventory.revision || baked.nodes.length !== expected.length
    || baked.nodes.some((node, i) => node.id !== expected[i].id || node.morphs !== expected[i].morphs))
    throw new Error('Character Package asset revision or decoded skeleton/morph layout changed.')
}

/** Source descriptor for the already validated isolated model. */
export function characterPackageAsset(scene: ChronoScene): Asset {
  const id = scene.projectModelScenes?.[0]?.model3d.assetId
  const asset = scene.assets.find(item => item.id === id && item.type === 'model3d')
  if (!asset) throw new Error('Character Package is missing its model asset.')
  return asset
}

/** Finite local samples, unit rotations within 1e-6 and discrete visibility.
 * Native morph weights may be negative or above 1 and are not normalized. */
function assertBakedRows(values: readonly number[], bake: BakedCharacter): void {
  if (values.some(value => !Number.isFinite(value) || Math.abs(value) > 1e6))
    throw new Error('Non-finite or out-of-range baked character value.')
  let i = 0
  while (i < values.length) {
    for (const node of bake.nodes) {
      if (Math.abs(Math.hypot(values[i + 3], values[i + 4], values[i + 5], values[i + 6]) - 1) > 1e-6
        || values[i + 10] !== 0 && values[i + 10] !== 1)
        throw new Error('Invalid baked joint rotation or visibility.')
      i += BAKED_TRANSFORM_STRIDE + node.morphs
    }
    for (let j = 0; j < (bake.helperIds?.length ?? 0); j++) {
      const weight = values[i++]
      if (!(weight >= 0 && weight <= 1)) throw Error('Invalid baked helper weight.')
    }
  }
}
