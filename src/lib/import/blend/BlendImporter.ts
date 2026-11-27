import { BlendContainer, decodeBlendBytes } from './core/index.js'
import { BlendSceneReader } from './BlendSceneReader.js'

export interface BlendImportLimits { readonly maxEncodedBytes?: number; readonly maxDecodedBytes?: number }
export interface BlendInspection {
  readonly blenderVersion: number
  readonly fileFormatVersion: 0 | 1
  readonly encoding: 'raw' | 'gzip' | 'zstd'
  readonly sceneCount: number
  readonly objectCount: number
  readonly meshCount: number
  readonly vertexCount: number
  readonly polygonCount: number
  readonly objectNames: readonly string[]
}

/** Decode BLEND bytes locally and expose SDNA-backed, renderer-independent
 * scene records. The returned reader borrows the decoded bytes; release it by
 * dropping the result. This function performs no project mutation. Invoke it
 * inside a Worker for large files so parsing never blocks the editor UI. */
export async function openBlend(input: Blob | ArrayBuffer | Uint8Array, limits: BlendImportLimits = {}): Promise<{
  readonly reader: BlendSceneReader
  readonly encoding: 'raw' | 'gzip' | 'zstd'
}> {
  const maxEncoded = limits.maxEncodedBytes ?? 256 * 1024 * 1024
  const maxDecoded = limits.maxDecodedBytes ?? 512 * 1024 * 1024
  const length = input instanceof Blob ? input.size : input instanceof Uint8Array ? input.byteLength : input.byteLength
  if (!Number.isSafeInteger(maxEncoded) || maxEncoded < 17 || length > maxEncoded) throw new RangeError('Encoded BLEND file exceeds import limit.')
  const bytes = input instanceof Blob ? new Uint8Array(await input.arrayBuffer())
    : input instanceof Uint8Array ? input : new Uint8Array(input)
  const decoded = decodeBlendBytes(bytes, maxDecoded)
  return { reader: new BlendSceneReader(new BlendContainer(decoded.bytes)), encoding: decoded.encoding }
}

/** Inspect full Object/Mesh topology without claiming material, modifier,
 * shader or animation compatibility. Any malformed required mesh fails. */
export async function inspectBlend(input: Blob | ArrayBuffer | Uint8Array, limits?: BlendImportLimits): Promise<BlendInspection> {
  const { reader, encoding } = await openBlend(input, limits)
  const objects = reader.objects(), meshes = reader.meshes()
  return { blenderVersion: reader.file.header.blenderVersion, fileFormatVersion: reader.file.header.formatVersion,
    encoding, sceneCount: reader.file.byCode.get('SC')?.length ?? 0,
    objectCount: objects.length, meshCount: meshes.length,
    vertexCount: meshes.reduce((sum, mesh) => sum + mesh.positions.length / 3, 0),
    polygonCount: meshes.reduce((sum, mesh) => sum + mesh.faceOffsets.length - 1, 0),
    objectNames: objects.map(object => object.name) }
}
