import { appendMembers } from './commands-asset-collections'
// ── Import Commands ───────────────────────────────────────────────────────────
//
// Atomic EditorCommands for all import types.
// Every import is one undo step — regardless of how many assets/layers it creates.
//
// Usage:
//   const cmd = makeImportAssetsCmd([asset], [layer], 'logo.png')
//   dispatchCommand(cmd)

import type { ChronoScene } from '../types'
import { isProjectModelAsset } from '../model3d/source/projectModelScenes'
import type { EditorCommand } from './commands-keyframe'
import type { Asset }   from '../asset/types'
import type { Layer }   from '../types/core'
import type { Track }   from '../types/core'

// ── Asset Import Command ──────────────────────────────────────────────────────

/**
 * Adds one or more assets + their layers atomically.
 * Used by Image, Video, Audio, Font handlers.
 */
export function makeImportAssetsCmd(
  assets: Asset[],
  layers: Layer[],
  label?: string,
): EditorCommand {
  const assetIds = new Set(assets.map(a => a.id))
  const layerIds = new Set(layers.map(l => l.id))
  const cmdLabel = label
    ?? (assets.length === 1 ? `Import ${assets[0].name}` : `Import ${assets.length} assets`)

  return {
    label: cmdLabel,
    authoring: { mode: 'import' },
    execute(scene: ChronoScene): ChronoScene {
      const existingAssetIds = new Set(scene.assets.map(a => a.id))
      const existingLayerIds = new Set(scene.layers.map(l => l.id))
      return {
        ...scene,
        assets: [
          ...scene.assets,
          ...assets.filter(a => !existingAssetIds.has(a.id)),
        ],
        layers: [
          ...scene.layers,
          ...layers.filter(l => !existingLayerIds.has(l.id)),
        ],
      }
    },
    undo(scene: ChronoScene): ChronoScene {
      return {
        ...scene,
        assets: scene.assets.filter(a => !assetIds.has(a.id)),
        layers: scene.layers.filter(l => !layerIds.has(l.id)),
      }
    },
  }
}

// ── Document Import Command ───────────────────────────────────────────────────

/**
 * Adds all items from a complex document import atomically:
 * assets, layers, and optionally tracks merged into the active timeline.
 * Used by SVG, Lottie, DXF handlers.
 */
export function makeImportDocumentCmd(params: {
  assets:    Asset[]
  layers:    Layer[]
  tracks?:   Track[]
  timelineId?: string
  label:     string
}): EditorCommand {
  const { assets, layers, tracks = [], timelineId, label } = params
  const assetIds = new Set(assets.map(a => a.id))
  const layerIds = new Set(layers.map(l => l.id))
  const trackTargets = new Set(tracks.map(t => t.target))

  return {
    label,
    authoring: { mode: 'import' },
    execute(scene: ChronoScene): ChronoScene {
      const existingAssetIds = new Set(scene.assets.map(a => a.id))
      const existingLayerIds = new Set(scene.layers.map(l => l.id))

      let newTimelines = scene.timelines

      // Merge tracks into the target timeline (or first one)
      if (tracks.length > 0 && newTimelines.length > 0) {
        const targetId = timelineId ?? newTimelines[0].id
        newTimelines = newTimelines.map(tl => {
          if (tl.id !== targetId) return tl
          const existingTargets = new Set(tl.tracks.map(t => t.target))
          return {
            ...tl,
            tracks: [
              ...tl.tracks,
              ...tracks.filter(t => !existingTargets.has(t.target)),
            ],
          }
        })
      }

      return {
        ...scene,
        assets: [
          ...scene.assets,
          ...assets.filter(a => !existingAssetIds.has(a.id)),
        ],
        layers: [
          ...scene.layers,
          ...layers.filter(l => !existingLayerIds.has(l.id)),
        ],
        timelines: newTimelines,
      }
    },
    undo(scene: ChronoScene): ChronoScene {
      return {
        ...scene,
        assets: scene.assets.filter(a => !assetIds.has(a.id)),
        layers: scene.layers.filter(l => !layerIds.has(l.id)),
        timelines: tracks.length === 0 ? scene.timelines : scene.timelines.map(tl => ({
          ...tl,
          tracks: tl.tracks.filter(t => !trackTargets.has(t.target)),
        })),
      }
    },
  }
}

// ── Delete Asset Command ──────────────────────────────────────────────────────

/**
 * Removes an asset and all layers that reference it.
 * Used by "Delete Asset" in the Asset Library panel.
 */
export function makeDeleteAssetCmd(
  assetId: string,
  referencingLayerIds: string[],
  prevScene: ChronoScene,
): EditorCommand {
  const assetToDelete = prevScene.assets.find(a => a.id === assetId)
  const layersToDelete = prevScene.layers.filter(l => referencingLayerIds.includes(l.id))

  return {
    label: `Delete asset${assetToDelete ? ` "${assetToDelete.name}"` : ''}`,
    execute(scene: ChronoScene): ChronoScene {
      if (isProjectModelAsset(scene, assetId)) throw new Error('This asset is used in a project 3D scene.')
      return {
        ...scene,
        assets: scene.assets.filter(a => a.id !== assetId),
        layers: scene.layers.filter(l => !referencingLayerIds.includes(l.id)),
      }
    },
    undo(scene: ChronoScene): ChronoScene {
      if (!assetToDelete) return scene
      const existingAssetIds = new Set(scene.assets.map(a => a.id))
      const existingLayerIds = new Set(scene.layers.map(l => l.id))
      return {
        ...scene,
        assets: existingAssetIds.has(assetId)
          ? scene.assets
          : [...scene.assets, assetToDelete],
        layers: [
          ...scene.layers,
          ...layersToDelete.filter(l => !existingLayerIds.has(l.id)),
        ],
      }
    },
  }
}

/**
 * Legacy import batches can attach one pending asset ID before registration.
 * Interactive edits validate registered IDs through makeAssetCollectionCmd.
 * Preserve a pre-existing membership when undoing a duplicate import.
 */
export function makeAddAssetToCollectionCmd(assetId: string, collectionId: string): EditorCommand {
  let added = false
  return {
    label: 'Add to collection',
    execute(scene) {
      added = false
      const assetCollections = (scene.assetCollections ?? []).map(collection => {
        if (collection.id !== collectionId) return collection
        const next = appendMembers(collection, [assetId])
        added = next !== collection
        return next
      })
      return !added && scene.assetCollections ? scene : { ...scene, assetCollections }
    },
    undo(scene) {
      if (!added) return scene
      return { ...scene, assetCollections: scene.assetCollections?.map(collection => collection.id !== collectionId
        ? collection : { ...collection, assetIds: collection.assetIds.filter(id => id !== assetId) }) }
    },
  }
}
