import { inspectOptimizeSource, readModelDocument } from '../../../source/readModelDocument'
import { optimizeGlb } from '../dense'
import type { OptimizeTarget } from '../target'
import { auditLodCandidate, type LodPose } from './audit'
import { selectMeshLod, type LodSelection } from './selection'

/** Transient inputs for a local model job. Targets are ordered from finer
 * to coarser. Position buffers are borrowed read-only until the job settles. */
export interface LodBuild {
  readonly targets: readonly OptimizeTarget[]
  readonly poses?: readonly LodPose[]
}

/** Serializable diagnostics only. The transient profile privately retains
 * one encoded GLB per available level, never the decoded render resources. */
export interface LodLevel {
  readonly level: number
  readonly target: number
  readonly triangles: number
  readonly metric: number
  readonly uvRetries: number
  readonly sampledDistance: number
  readonly selectionDistance: number
  readonly bytes: number
  readonly decoded?: number
  readonly unavailable?: string
  readonly stop: string
}

/** Build and validate one to three independent bind-space reductions. Use
 * in a disposable worker. Termination cancels a running WASM call. The job
 * checks aborts between levels and only publishes a fully audited profile.
 *
 * The SHA-256 revision belongs to the immutable original. Each derived GLB
 * retains M14 metadata and must pass the standard reader. A dense source
 * that exceeds normal admission remains a valid generation input but cannot
 * be selected as LOD0. Call select once per shot or on viewport transitions,
 * not per pixel. Releasing the profile releases all private byte buffers.
 * Distances are sampled, never bounds on unsampled animation or geometry. */
export async function buildMeshLodProfile(source: ArrayBuffer, build: LodBuild, expectedDigest?: string, signal?: AbortSignal, limits?: Parameters<typeof inspectOptimizeSource>[1]) {
  signal?.throwIfAborted()
  if (!Array.isArray(build.targets) || !build.targets.length || build.targets.length > 3)
    throw Error('LOD requires one to three derived levels.')
  const targets = build.targets.map(({mode,target,error}) => ({mode,target,error}))
  const poses = build.poses ?? []
  if (!Array.isArray(poses) || poses.length > 8) throw Error('LOD supports at most eight sampled poses.')
  const { json } = inspectOptimizeSource(source, limits)
  const parts = json.meshes.flatMap((m:{ primitives:unknown[] })=>m.primitives).length
  let poseBytes = 0
  for (const pose of poses) {
    if (!Array.isArray(pose) || pose.length !== parts) throw Error('LOD pose primitive count mismatch.')
    for (const points of pose) {
      if (!(points instanceof Float32Array)) throw Error('Invalid LOD pose coordinates.')
      poseBytes += points.byteLength
    }
  }
  if (poseBytes > 32*1024**2) throw Error('LOD pose samples exceed 32 MiB.')
  const original = source.slice(0)
  let decoded: number | undefined, unavailable: string | undefined
  try { decoded = readModelDocument(original).estimatedBytes }
  catch (error) { unavailable = (error as Error).message }
  const levels: LodLevel[] = [], models: ArrayBuffer[] = [original]
  let revision = expectedDigest, deformable = false
  for (const target of targets) {
    let sampledDistance = 0
    const derived = await optimizeGlb(original, target, revision, (candidate,retry) => {
      signal?.throwIfAborted()
      const audit = auditLodCandidate(candidate, poses, retry)
      if (!audit) return false
      deformable ||= audit.deformable
      sampledDistance = Math.max(sampledDistance, audit.distance)
      return true
    }, limits)
    signal?.throwIfAborted()
    revision = derived.digest
    const { before, after, error, stop, target: requested, profileRetries:uvRetries=0 } = derived.report
    if (!levels.length) levels.push(Object.freeze({level:0, target:before, triangles:before, metric:0, uvRetries:0,
      sampledDistance:0, selectionDistance:0, bytes:original.byteLength, decoded, unavailable, stop:'identity'}))
    const finer = levels[levels.length-1]
    if (requested >= finer.target || after >= finer.triangles)
      throw Error(`LOD requires decreasing counts. Requested ${requested}, got ${after} (${stop}).`)
    levels.push(Object.freeze({level:levels.length, target:requested, triangles:after, metric:error, sampledDistance, uvRetries,
      selectionDistance:Math.max(finer.selectionDistance,sampledDistance), bytes:derived.bytes.byteLength,
      decoded:derived.decoded, stop}))
    models.push(derived.bytes)
  }
  const manifest = Object.freeze({version:1 as const, digest:revision!, levels:Object.freeze(levels), deformable, poses:poses.length})
  const distances = levels.map(item => item.selectionDistance)
  return Object.freeze({
    manifest,
    /** Return one caller-owned, transferable GLB. A nonzero automatic shot
     * selection for a deformable model needs explicit sampled poses. Fixed
     * levels remain available for review. Never silently choose a smaller
     * mesh when the requested original exceeds normal import budgets. */
    select(selection: LodSelection) {
      const level = selectMeshLod(distances, selection), info = levels[level]
      if (info.unavailable) throw Error(`LOD0 unavailable: ${info.unavailable}`)
      if (level && selection.mode === 'shot' && manifest.deformable && !manifest.poses)
        throw Error('Automatic LOD for a deforming shot requires sampled poses.')
      return { manifest, level, bytes: models[level].slice(0) }
    },
  })
}
