import type { SplinePathData } from '../../types/spline'
import { noiseSplineObjects } from '../../spline/modeling/parametric'
import type { GeometryModifierDescriptor } from '../geometryTypes'
import { numberSetting, splineSeedSetting, targetSetting } from '../settings'
import { modifierObjectTargets } from './objectTargets'
import { SplineModifier } from './SplineModifier'

/** A deterministic smooth spline displacement. Geometry/configuration are
 * serializable; the evaluator reuses existing spline and noise implementations. */
export class NoiseModifier extends SplineModifier {
  static readonly descriptor: GeometryModifierDescriptor = {
    type: 'splineNoise', label: 'Noise', category: 'spline', inputs: ['spline'], output: 'spline', addable: true,
    description: 'Displace the path along its normal with seeded smooth noise. Smaller scale increases the frequency of variation. Edge endpoints stay attached.',
    fields: [
      { key: 'amplitudePx', label: 'Amplitude', kind: 'number', min: 0, max: 10000, step: 1, unit: 'local px' },
      { key: 'scalePx', label: 'Scale', kind: 'number', min: 1, max: 10000, step: 1, unit: 'local px' },
      { key: 'seed', label: 'Seed', kind: 'number', min: 0, max: 0x7fffffff, step: 1, integer: true },
      { key: 'preserveCorners', label: 'Preserve corners', kind: 'boolean' },
      { key: 'preserveEndpoints', label: 'Preserve open endpoints', kind: 'boolean' },
      { key: 'objectIds', label: 'Objects', kind: 'objects' },
      { key: 'segmentIds', label: 'Edges', kind: 'segments' },
    ],
  }
  static defaults() { return { amplitudePx: 5, scalePx: 48, seed: 1, preserveCorners: true, preserveEndpoints: true, objectIds: [], segmentIds: [] } }
  readonly descriptor = NoiseModifier.descriptor

  /** Validate persisted settings before sampling; invalid values never mutate source. */
  private options() {
    const { settings } = this
    const { preserveCorners, preserveEndpoints } = settings
    if (typeof preserveCorners !== 'boolean' || typeof preserveEndpoints !== 'boolean')
      throw new Error('Noise needs explicit boolean corner and endpoint options.')
    return {
      amplitudePx: numberSetting(settings, 'amplitudePx', 0, 10000),
      scalePx: numberSetting(settings, 'scalePx', 1, 10000),
      seed: splineSeedSetting(settings.seed),
      preserveCorners,
      preserveEndpoints,
      segmentIds: targetSetting(settings, 'segmentIds'),
    }
  }

  validate(): void { this.options(); targetSetting(this.settings, 'objectIds') }

  /** Scope is explicit edges or the currently eligible Objects in the stage. */
  protected evaluateSpline(data: SplinePathData): SplinePathData {
    const options = this.options()
    if (!options.amplitudePx) return data
    return noiseSplineObjects(data, options.segmentIds.length ? [] : modifierObjectTargets(data, this.settings), options)
  }
}
