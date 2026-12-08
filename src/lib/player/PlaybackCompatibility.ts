import { needsTypedWirePlayback } from '../wiring/helpers'
import { hasDynamicMeshPlayback } from '../mesh2d/surfaceMask/dynamicMask'
import { hasSpatialMesh } from '../mesh2d/spatial25d/validation'
import manifest from '../../../compatibility/playback.json'
import type { ChronoScene, Timeline } from '../types'

type PlaybackFeature = keyof typeof manifest.features
type PlaybackRequirement = { version: number; features: PlaybackFeature[] }
type CurvePlaybackScene = Pick<ChronoScene, 'layers'> & Partial<Pick<ChronoScene, 'timelines'>>

const runtime: { current: string; releases: Readonly<Record<string, Readonly<Record<string, string>>>> } = manifest.targets.runtime
const inclusiveGuards = 'state-machine-inclusive-guards' satisfies PlaybackFeature
export const playbackRuntimeVersion = runtime.current

/** Add the playback contract to portable web exports. HDR is a display option,
 * so the same exported scene can still play on an SDR display. */
export function webPlaybackRequirements(scene: CurvePlaybackScene & Partial<Pick<ChronoScene, 'composition' | 'parameterWires' | 'stateMachines'>>): PlaybackRequirement {
  const features: PlaybackFeature[] = ['web-player-json']
  if (scene.parameterWires?.some(needsTypedWirePlayback)) features.push('typed-wire-properties-v1')
  if (scene.stateMachines?.some(machine => machine.transitions.some(({ guard }) => guard?.op === '>=' || guard?.op === '<='))) {
    features.push(inclusiveGuards)
  }
  if (scene.layers.some(layer => layer.particleEmitter?.mode === 'simulation')) features.push('particle-simulation-v1')
  if (scene.layers.some(layer => layer.fluidPlayback)) features.push('liquid-playback-2d-v1')
  if (scene.layers.some(layer => layer.gasPlayback?.solverVersion === 2)) features.push('flame-playback-2d-v2')
  if (scene.layers.some(layer => layer.gasPlayback && layer.gasPlayback.solverVersion !== 2)) features.push('gas-playback-2d-v1')
  if (scene.layers.some(layer => layer.type === 'model3d')) features.push('boxed-3d')
  if (scene.layers.some(layer => layer.model3d?.modeling?.version === 2)) features.push('editable-poly-3d')
  if (scene.layers.some(layer => layer.model3d?.version === 6)) features.push('native-shapes-3d')
  if (scene.composition?.depth25d?.enabled) { features.push('depth-25d');if(scene.composition.depth25d.schemaVersion===2)features.push('spatial-cards-25d') }
  if(scene.layers.some(hasSpatialMesh))features.push('vertex-depth-25d')
  if (scene.layers.some(layer => layer.strand2d?.enabled)) features.push('bone-strands-2d')
  if (scene.layers.some(layer => layer.surfaceMask2d?.enabled || hasDynamicMeshPlayback(layer))) features.push('mesh-surface-mask-2d')
  if (scene.layers.some(layer => layer.surfaceInk2d?.enabled)) features.push('surface-ink-2d')
  if (scene.layers.some(layer => layer.footContact2d?.plants.length)) features.push('foot-contact-2d')
  if (scene.layers.some(layer => layer.mesh2d?.skin)) features.push('mesh-skin-2d')
  features.push(...curvePlaybackFeatures(scene))
  return { version: manifest.contractVersion, features }
}

/** Scan source tracks retained in playback, including owner-local 3D clips.
 * Legacy out-of-range settings and ordinary Hold keys keep existing requirements. */
function curvePlaybackFeatures(scene: CurvePlaybackScene): PlaybackFeature[] {
  let range = false, rightHold = false
  const scan = (timelines: readonly Timeline[]) => {
    for (const timeline of timelines) for (const track of timeline.tracks) {
      range ||= track.outOfRange?.version === 2
      rightHold ||= track.keyframes.some(key => key.easing?.type === 'hold' && key.easing.holdSide === 'right' && key.tangentMode !== 'linear')
      if (range && rightHold) return
    }
  }
  scan(scene.timelines ?? [])
  for (const layer of scene.layers) {
    if (range && rightHold) break
    scan(layer.model3d?.animation?.clips ?? [])
  }
  const result: PlaybackFeature[] = []
  if (range) result.push('curve-out-of-range-v2')
  if (rightHold) result.push('right-sided-hold')
  return result
}

/** Legacy outputs cannot convey these curve behaviors to released consumers.
 * Reject before writing the artifact rather than silently changing the curve. */
export function assertLegacyCurvePlayback(scene: CurvePlaybackScene, output: string): void {
  const unavailable = curvePlaybackFeatures(scene)
  if (unavailable.length) throw new Error(
    `${output} cannot play every curve in this scene (${unavailable.join(', ')}). Bake the affected channels in the Curve Editor, or use raster output.`,
  )
}

/** Validate declared requirements before replacing a loaded scene. Scenes
 * exported before the playback contract was introduced retain their old path.
 * Conditional features are admitted here and checked by the drawing backend. */
export function assertPlaybackCompatibility(scene: { playbackRequirements?: unknown } | ChronoScene): void {
  if (!('playbackRequirements' in scene)) return
  const requirement = scene.playbackRequirements
  if (typeof requirement !== 'object' || requirement === null
    || !('version' in requirement) || requirement.version !== manifest.contractVersion
    || !('features' in requirement) || !Array.isArray(requirement.features)
    || !requirement.features.every(feature => typeof feature === 'string')) {
    throw new Error(`Unsupported Chorono playback contract (runtime ${playbackRuntimeVersion}).`)
  }
  const support = runtime.releases[playbackRuntimeVersion]
  const unavailable = requirement.features.filter(feature => {
    // This source build owns the shared guard evaluator. The compatibility
    // matrix separately tracks support in published sibling runtime versions.
    if (feature === inclusiveGuards) return false
    if (!Object.prototype.hasOwnProperty.call(support, feature)) return true
    const state = support[feature]
    return state !== 'supported' && state !== 'conditional'
  })
  if (unavailable.length) {
    throw new Error(`Chorono runtime ${playbackRuntimeVersion} does not support: ${unavailable.join(', ')}.`)
  }
}
