import { assetSourcePool } from '../../asset/sources'
import { makeImportAssetsCmd } from '../../editor/commands-import'
import type { EditorCommand } from '../../editor/commands-keyframe'

/** Encode a borrowed UI raster before asynchronous completion and add one
 * managed image asset to the active document. Its object URL is transferred
 * through the import command and the temporary creator lease is released. */
export function importMaskBitmap(canvas: HTMLCanvasElement, name: string, documentSignal: AbortSignal,
  canApply: () => boolean, dispatch: (command: EditorCommand) => void): Promise<void> {
  const { width, height } = canvas
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob || documentSignal.aborted || !canApply()) { reject(new Error('The document changed before the mask was saved.')); return }
    const source = assetSourcePool.create(blob)
    try {
      dispatch(makeImportAssetsCmd([{
        id: crypto.randomUUID(), name, type: 'image', url: source.url, width, height,
        runtime: { objectUrl: source.url }, storage: { mode: 'external', originalFileName: name },
      }], []))
      resolve()
    } catch (error) { reject(error) }
    finally { source.release() }
  }, 'image/png'))
}
