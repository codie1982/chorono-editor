import type { ActionRegistry } from '@/lib/ai/ActionRegistry'
import type { DynamicMeshTarget } from '@/lib/mesh2d/surfaceMask/dynamicMask'
import { dynamicMeshBinding, isDynamicMeshTarget } from '@/lib/mesh2d/surfaceMask/dynamicBake'
import { makeSetModifierSettingsCmd } from '../modifiers/commands'

const id = { type: 'string', pattern: '^[\\w-]{1,128}$', description: 'Stable layer, modifier or image asset identifier.' }

/** Edit the existing Dynamic Mesh row through its native modifier command.
 * A null image clears the corresponding look without editing applied assets.
 * Contacts are baked separately from these bounded source settings.
 */
export function registerDynamicMeshActions(registry: ActionRegistry): void {
  registry.register<{
    layerId: string; modifierId: string; targets?: DynamicMeshTarget[]
    startMs?: number; endMs?: number; resolution?: number
    textureAId?: string | null; textureBId?: string | null
  }>({
    id: 'geometry2d.dynamicMesh', toolName: 'set_dynamic_mesh',
    description: 'Edit an enabled Dynamic Mesh row with up to 16 contact targets. Optionally use a target image mask and two images for playback. Time is composition ms; endMs=0 uses the composition duration. Prepare the contact map separately.',
    parameters: { type: 'object', properties: {
      layerId: id, modifierId: id,
      targets: { type: 'array', maxItems: 16, description: 'Complete contact target list.', items: { type: 'object', required: ['layerId'], additionalProperties: false,
        properties: { layerId: id, maskAssetId: { ...id, description: 'Optional image to stamp using the target placement.' },
          radiusPx: { type: 'number', minimum: .25, maximum: 512, description: 'Optional particle contact radius in composition pixels.' } } } },
      startMs: { type: 'number', minimum: 0, description: 'First contact sample in composition ms.' },
      endMs: { type: 'number', minimum: 0, description: 'Last contact sample in composition ms. Zero uses composition duration.' },
      resolution: { anyOf: [128, 256, 512].map(size => ({ type: 'integer', minimum: size, maximum: size })),
        description: 'Square atlas resolution in texels per side, 128, 256 or 512.' },
      textureAId: { description: 'Image for untouched texels, or null to clear.', anyOf: [id, { type: 'null' }] },
      textureBId: { description: 'Image for affected texels, or null to clear.', anyOf: [id, { type: 'null' }] },
    }, required: ['layerId', 'modifierId'] },
    toCommand: ({ layerId, modifierId, targets, textureAId, textureBId, ...timing }, scene) => {
      dynamicMeshBinding(scene, { layerId, modifierId })
      for (const target of targets ?? []) {
        const layer = scene.layers.find(candidate => candidate.id === target.layerId)
        if (!layer || !isDynamicMeshTarget(layer, layerId)) throw new Error('Choose an eligible Dynamic Mesh target layer.')
      }
      for (const assetId of [textureAId, textureBId, ...(targets ?? []).map(target => target.maskAssetId)]) {
        if (assetId && !scene.assets.some(asset => asset.id === assetId && asset.type === 'image'))
          throw new Error('Choose an existing Dynamic Mesh image asset.')
      }
      return makeSetModifierSettingsCmd(scene, layerId, modifierId, { ...timing,
        ...(targets === undefined ? {} : { targets }),
        ...(textureAId === undefined ? {} : { textureAId: textureAId ?? undefined }),
        ...(textureBId === undefined ? {} : { textureBId: textureBId ?? undefined }),
      })
    },
  })
}
