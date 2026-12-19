import type { Asset, ChronoScene, Layer } from '../../types'
import { canonicalJson, hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { modelAssetIds } from '../content/modelContent'
import { modelTextureAssetIds } from '../texture/modelTextureSets'
import { modelRenderShotSample, type ModelRenderShotOutput } from './modelRenderSequence'

/** Zero-based output index and source frame. IDs refer to native queue and
 * scene records. No filesystem paths or transient object URLs are retained. */
export interface ModelBoxOutput {
  version: 1
  ownerId: string
  jobId: string
  index: number
  frame: number
  cameraId?: string
  cameraName?: string
  sourceHash?: string
}

/** Detect changes to authored 3D data, its tracks or imported dependencies.
 * Exclude outer box sizing, picture mode, 2D placement and temporary URLs so
 * choosing a rendered image or reopening a project does not obsolete it.
 * This is a local change detector, not authentication of file contents. */
export function modelBoxSourceHash(scene: ChronoScene, layer: Layer): string {
  if (!layer.model3d) throw new Error('The 3D source is unavailable.')
  const { boxView: _picture, ...model } = layer.model3d
  const ids = new Set([...modelAssetIds(model), ...modelTextureAssetIds(model, false)])
  const assets = scene.assets.filter(asset => ids.has(asset.id)).map(({ id, metadata }) =>
    ({ id, bytes: metadata?.filesize, imported: metadata?.importedAt })).sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
  const tracks = scene.timelines.flatMap(timeline => timeline.tracks.filter(track => track.target.startsWith(`layers.${layer.id}.model3d.`)))
  return hashCanonicalRecords('model-box-output-v1', [canonicalJson(model), canonicalJson(assets), canonicalJson(tracks)])
}

/** Preserve shot-specific cameras and frame numbers from a native sequence.
 * Single-frame jobs use the nearest source frame to avoid rounding down
 * integer indices after conversion to fractional milliseconds. */
export function modelBoxOutput(ownerId: string, job: { id: string; cameraId?: string; cameraName?: string;
  fps: number; startMs: number; frameCount: number; shots?: readonly ModelRenderShotOutput[]; modelSourceHash?: string }, index: number): ModelBoxOutput {
  if (!Number.isInteger(index) || index < 0 || index >= job.frameCount) throw new Error('Choose an available render frame.')
  const shot = modelRenderShotSample(job.shots, index)
  return { version: 1, ownerId, jobId: job.id, index, sourceHash: job.modelSourceHash,
    cameraId: shot?.cameraId ?? job.cameraId, cameraName: shot?.cameraName ?? job.cameraName,
    frame: shot?.sourceFrame ?? Math.round(job.startMs * job.fps / 1000) + index }
}

/** A frame reused from the same project retains its original asset ID. */
export function savedModelBoxFrame(assets: readonly Asset[], output: ModelBoxOutput): Asset | undefined {
  return assets.find(asset => {
    const record = asset.metadata?.modelRender
    return asset.type === 'image' && record?.version === 1 && record.ownerId === output.ownerId &&
      record.jobId === output.jobId && record.index === output.index
  })
}
