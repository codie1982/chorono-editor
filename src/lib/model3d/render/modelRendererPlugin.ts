import { modelResourceLookup } from '../inspection/modelResourceLookup'
import { modelTextureAssetIds } from '../texture/modelTextureSets'
import { modelAssetIds } from '../content/modelContent'
import type { LayerRendererPlugin } from '../../registry/LayerRendererRegistry'
import { drawEmptyModelScenePreview, isEmptyModelScene } from './EmptyModelScenePreview'
import { isExtendedCanvasContext } from '../../render/color/ExtendedCanvas'
import { drawImageLayer, drawVideoLayer } from '../../renderer'
import { videoForLayer } from '../../asset/visual/AssetElementMap'
import { modelBoxVideoLayer } from '../source/modelBoxView'
import { drawBoxSequence } from './boxSequence/draw'
import { modelBoxInspection } from '../inspection/modelBoxPreview'
/** Composite a prepared transparent 3D surface through the ordinary 2D paint
 * pipeline (affine, opacity, masks, effects and stacking). Preparation ownership
 * is the same media session used by viewport/final jobs. No lazy async work or
 * viewport LOD enters this plugin. Editor placeholders never count as output. */
export const modelRendererPlugin: LayerRendererPlugin = {
  id: 'model3d',
  supports: layer => layer.type === 'model3d',
  mediaDependencies: layer => {
    const view = layer.model3d?.boxView
    if (view?.kind === 'sequence') return {assetIds: view.mask && view.mask.assetId !== view.assetId
      ? [view.assetId,view.mask.assetId] : [view.assetId]}
    return { assetIds: view?.kind === 'image' || view?.kind === 'video'
      ? [view.assetId] : [...modelAssetIds(layer.model3d), ...modelTextureAssetIds(layer.model3d, false)] }
  },
  paint: { alphaSafe: true, regionSafe: true, localBounds: layer => layer.size ? { x: 0, y: 0, width: layer.size.width, height: layer.size.height } : null },
  render: (ctx, layer, editorView) => {
    const data = layer.model3d, size = layer.size
    const boxView = data?.boxView
    if (size && boxView?.kind === 'sequence') {
      try {
        if (drawBoxSequence(ctx,layer,boxView)) return
      } catch (error) {
        if (ctx.assets.finalOutput || isExtendedCanvasContext(ctx.canvas)) throw error
        ctx.canvas.fillStyle='#fcd34d'
        ctx.canvas.fillText(error instanceof Error ? error.message : 'Sequence unavailable',12,28)
      }
      return
    }
    if (size && (boxView?.kind === 'image' || boxView?.kind === 'video')) {
      const element = boxView.kind === 'image' ? ctx.assets.get(boxView.assetId) : videoForLayer(ctx.assets, layer.id, boxView.assetId)
      if (element) {
        if (boxView.kind === 'image') drawImageLayer(ctx.canvas, { ...layer, image: { assetId: boxView.assetId, objectFit: 'cover' } }, ctx.assets)
        else drawVideoLayer(ctx.canvas, modelBoxVideoLayer(layer)!, ctx.assets)
        return
      }
      if (ctx.assets.finalOutput) throw new Error(`3D box media '${boxView.assetId}' is not prepared.`)
    }
    const model = data && boxView?.kind !== 'image' && boxView?.kind !== 'video' && ctx.assets.modelForAsset?.(data.assetId)
    let renderError: string | undefined
    if (model && data && size) {
      try {
        const lookup = modelResourceLookup(ctx.assets)
        const editing = ctx.renderMode === 'editor' && !ctx.assets.finalOutput
        const preview = editing ? editorView?.modelPreview : undefined
        if (editing && isEmptyModelScene(data, model))
          drawEmptyModelScenePreview(ctx.canvas, data, model, size.width, size.height, lookup, preview)
        else model.draw(ctx.canvas, data, size.width, size.height, lookup, modelBoxInspection(data, preview), !ctx.assets.finalOutput)
        return
      }
      catch (error) {
        if (ctx.assets.finalOutput || isExtendedCanvasContext(ctx.canvas)) throw error
        renderError = error instanceof Error ? error.message : String(error)
      }
    }
    if (ctx.assets.finalOutput) throw new Error(`3D model '${layer.name}' is not prepared; use the media-frame output pipeline.`)
    ctx.canvas.fillStyle = '#334155'; ctx.canvas.fillRect(0, 0, size?.width ?? 400, size?.height ?? 400)
    ctx.canvas.fillStyle = '#e2e8f0'; ctx.canvas.font = '14px sans-serif'
    const assetId = boxView?.kind === 'image' || boxView?.kind === 'video' ? boxView.assetId : data?.assetId
    const error = renderError || (assetId && ctx.assets.media?.snapshot().errors[assetId])
    ctx.canvas.fillText(error ? '3D box source unavailable — check resources' : assetId ? 'Preparing 3D box…' : 'Import a GLB/glTF model', 12, 28)
  },
}
