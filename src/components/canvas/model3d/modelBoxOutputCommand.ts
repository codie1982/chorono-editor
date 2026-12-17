import type { DesktopRenderJob, desktopRender } from '@/components/desktop/desktopRender'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeImportAssetsCmd } from '@/lib/editor/commands-import'
import { makeReimportAssetCmd } from '@/lib/editor/commands-reimport-asset'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { modelBoxOutput, modelBoxSourceHash, savedModelBoxFrame } from '@/lib/model3d/render/modelBoxOutput'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import type { Asset, Layer } from '@/lib/types'
import { modelBoxPictureCommand } from './modelBoxPictureCommand'
import type { QuickRenderHost } from './quickModelRender'

type NativeFrames = Pick<NonNullable<ReturnType<typeof desktopRender>>, 'frame'>

/** Copy one verified queue frame to a regular image asset and bind its ID in
 * the same Undo step. Existing copies are reused. A stale automatic completion
 * can be chosen manually, but never replaces a newer camera or document.
 * A missing asset can be explicitly reconnected by stable ID. ImageHandler
 * owns decoding, size validation and transient source leases.
 * Release on success (after document adoption), cancellation and failure. */
export async function applyModelBoxOutput(host: QuickRenderHost, layer: Layer, job: DesktopRenderJob, index: number,
  automatic: boolean, api: NativeFrames, signal: AbortSignal, reconnectId?: string): Promise<void> {
  const scene = host.getScene(), revision = host.getRevision()
  const apply = host.apply
  const lifetime = AbortSignal.any([host.document, signal])
  const check = () => {
    lifetime.throwIfAborted()
    if (!scene.layers.includes(layer) || host.scope[1] !== layer.id || host.getRevision() !== revision || host.getScene() !== scene)
      throw new Error('The selection or document changed. Choose the output again.')
  }
  check()
  if (!apply || job.state !== 'completed' || index >= job.completed) throw new Error('This frame is not ready.')
  const output = modelBoxOutput(layer.id, job, index)
  const view = layer.model3d?.boxView
  if (automatic && (revision !== job.revision || view?.kind !== 'scene-camera' || view.cameraId !== output.cameraId ||
      output.sourceHash !== modelBoxSourceHash(scene, layer))) {
    throw new Error('The source changed while rendering. The frame is available in Outputs.')
  }
  const saved = savedModelBoxFrame(scene.assets, output)
  if (reconnectId && (reconnectId !== saved?.id || view?.kind !== 'image' || view.assetId !== reconnectId))
    throw new Error('The rendered image changed. Choose a frame again.')
  const commit = (asset: Asset, imported: boolean) => {
    check()
    const id = saved?.id ?? asset.id
    const next = selectModelBoxPicture(layer, { kind: 'image', assetId: id }, [{ ...asset, id }])
    const picture = modelBoxPictureCommand(scene, layer, next)
    if (!imported) return apply(picture)
    const adopt = saved ? makeReimportAssetCmd(scene, saved, asset) : makeImportAssetsCmd([asset], [])
    apply(makeBatchCmd('Use 3D render', [adopt, picture]))
  }
  if (saved?.url && !reconnectId) return commit(saved, false)
  const bytes = await api.frame(...host.scope, job.id, index)
  check()
  const file = new File([new Uint8Array(bytes)], `3D Render · ${output.frame} · ${job.id.slice(0, 8)}.png`, { type: 'image/png' })
  const result = await new ImageHandler().handle(file, undefined, undefined, { signal: lifetime })
  try {
    const asset = result.assets[0]
    if (asset?.type !== 'image' || asset.width !== job.settings.width || asset.height !== job.settings.height)
      throw new Error('The frame dimensions differ from the render. The current picture was preserved.')
    commit({ ...asset, metadata: { ...asset.metadata, modelRender: output } }, true)
  } finally { releaseImportSources(result) }
}
