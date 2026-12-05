import { SplineModifier } from './SplineModifier'
import type { GeometryModifierDescriptor } from '../geometryTypes'
import type { SplinePathData } from '../../types/spline'
import { numberSetting, splineSeedSetting, targetSetting } from '../settings'
import { modifierObjectTargets } from './objectTargets'
import { zigZagSplineObjects } from '../../spline/modeling/parametric'

/** Sharp local normal displacement with optional seeded peak variation.
 * Legacy recipes default to uniform peaks, independent of the seed. */
export class ZigZagModifier extends SplineModifier {
  static readonly descriptor: GeometryModifierDescriptor = { type: 'zigZag', label: 'Zig Zag', category: 'spline', inputs: ['spline'], output: 'spline', addable: true,
    description: 'Make alternating sharp peaks with pinned ends. Randomness varies peak height using the Seed. At 0% Randomness the pattern stays uniform. Amplitude 0 preserves the input.',
    fields: [{ key: 'amplitudePx', label: 'Amplitude', kind: 'number', min: 0, max: 10000, step: 1, unit: 'local px' },
      { key: 'spacingPx', label: 'Max peak spacing', kind: 'number', min: .1, max: 10000, step: 1, unit: 'local px' },
      { key: 'randomness', label: 'Randomness', kind: 'number', min: 0, max: 100, step: 1, unit: '%', animationDefault: 0 },
      { key: 'seed', label: 'Seed', kind: 'number', min: 0, max: 0x7fffffff, step: 1, integer: true, animationDefault: 1 },
      { key: 'objectIds', label: 'Objects', kind: 'objects' },
      { key: 'segmentIds', label: 'Edges', kind: 'segments' }] }
  static defaults() { return { amplitudePx: 5, spacingPx: 20, randomness: 0, seed: 1, objectIds: [], segmentIds: [] } }
  readonly descriptor = ZigZagModifier.descriptor

  /** Read admitted settings once per execution; absent legacy fields use defaults. */
  private options() {
    const { settings } = this
    return {
      amplitudePx: numberSetting(settings, 'amplitudePx', 0, 10000),
      spacingPx: numberSetting(settings, 'spacingPx', .1, 10000),
      randomness: settings.randomness === undefined ? 0 : numberSetting(settings, 'randomness', 0, 100),
      seed: splineSeedSetting(settings.seed === undefined ? 1 : settings.seed),
      segmentIds: settings.segmentIds === undefined ? [] : targetSetting(settings, 'segmentIds'),
    }
  }

  validate(): void { this.options(); targetSetting(this.settings, 'objectIds') }

  /** Edge scope leaves every other source segment and its controls intact. */
  protected evaluateSpline(data: SplinePathData): SplinePathData {
    const options = this.options()
    const objects = options.segmentIds.length ? [] : modifierObjectTargets(data, this.settings)
    return zigZagSplineObjects(data, objects, options.amplitudePx, options.spacingPx, options)
  }
}
