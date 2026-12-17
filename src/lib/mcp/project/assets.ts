import type { HistoryState } from '../../editor/history'
import { projectAssetUsage } from '../../editor/session/ProjectAssetUsage'
import { modelAssetService } from '../../model3d/resources/ModelAssetService'
import { sourceRevision } from './documents'
import { MAX_MODEL_BYTES } from '../../model3d/source/readModelDocument'

/** Summarize direct, committed owners before replacing any bytes. A missing
 * active library entry cannot be silently recreated from an inactive canvas. */
export function inspectProjectAsset(history: HistoryState, assetId: string) {
  const asset = history.present.assets.find(item => item.id === assetId)
  if (!asset) throw new Error('Unknown project asset. Read list_assets in the active scene.')
  const usage = projectAssetUsage(history, assetId)
  const limitation = asset.type !== 'image' && asset.type !== 'model3d'
    ? 'Only static images and self-contained 3D models support reimport.'
    : usage.imageDocuments.length ? 'This bitmap is a document dependency. Reimport the editable image instead.'
      : usage.inactiveBindings.length ? 'A different canvas has revision-bound model content. Relink that model first.'
        : null
  return { assetId, name: asset.name, type: asset.type,
    ...(asset.type === 'model3d' ? { modelMemory: modelAssetService.getSnapshot() } : {}),
    sourceRevision: sourceRevision(asset), ...usage, limitation }
}

type Replacement = { assetId: string; sourceRevision: string; name: string; mimeType: string; data: string }

/** Check the exact reviewed source before allocating bytes. The importer
 * independently validates the format, decoded dimensions and model layout. */
export function replacementFile(history: HistoryState, args: Replacement) {
  const usage = inspectProjectAsset(history, args.assetId)
  if (args.sourceRevision !== usage.sourceRevision) throw new Error('Asset changed. Read get_project_asset_usage again.')
  if (usage.limitation) throw new Error(usage.limitation)
  if ((usage.type === 'model3d') !== args.mimeType.startsWith('model/')) throw new Error('Choose a file of the same asset type.')
  const bytes = atob(args.data)
  if (!bytes.length || bytes.length > MAX_MODEL_BYTES) throw new Error('Provide up to 16 MiB of raw replacement bytes.')
  return new File([Uint8Array.from(bytes, c => c.charCodeAt(0))], args.name, { type: args.mimeType })
}
