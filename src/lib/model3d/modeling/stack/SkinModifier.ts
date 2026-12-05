import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { assertNativeSkinSource, type NativeSkinSource } from '../organic/nativeSkinSource'
import { nativeSkinVertexEvaluator } from '../organic/applyNativeSkin'
import { deformPolyStage } from '../spline/deformPolyStage'
/** Q1-O static native LBS + bind-space relative/corrective morph trial.
 * Object-owned skeleton shares mesh-local placement, so S=Jpose·inverseBind;
 * renderer applies the common object/scene/world transform exactly once.
 * Morph deltas add BEFORE Skin. Optional driver is local Euler pose angle,
 * not sampled world rotation. Unknown topology/rest/IDs reject Needs Rebind.
 * Rigid bones,≤4 influences; unweighted vertices remain rest/morphed input.
 * Normals rebuild from final faces; UV/material/IDs/topology remain unchanged.
 * This does not alter imported glTF skin or its preserved inverse binds. */
export class SkinModifier extends PolyModifier {
  readonly descriptor = { type: 'skin', label: 'Skin · Organic trial', category: 'Rig', fields: [], addable: true } as const
  validate(): void {
    if (Object.keys(this.settings).join(',') !== 'source') throw new Error('Skin needs one typed source.')
    assertNativeSkinSource(this.settings.source)
  }
  protected evaluate(input: PolyStage): PolyStage {
    const source = this.settings.source as NativeSkinSource
    return deformPolyStage(input, nativeSkinVertexEvaluator(input.mesh, source).position, 'Native Skin', 'sweep')
  }
}
