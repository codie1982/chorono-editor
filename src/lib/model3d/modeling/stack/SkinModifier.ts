import { Matrix4, Vector3 } from 'three'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { topologyFingerprint } from './contracts'
import { assertNativeSkinSource, nativeBoneMatrices, nativeRestFingerprint, type NativeSkinSource } from '../organic/nativeSkinSource'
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
    const source = this.settings.source as NativeSkinSource, vertices = new Set(input.mesh.vertices.map(v => v.id))
    if (source.bind.inputFingerprint !== topologyFingerprint(input.mesh) || source.bind.restFingerprint !== nativeRestFingerprint(source.bones)) throw new Error('Needs Rebind: native Skin topology or rest hierarchy changed. Rebind to Rest explicitly.')
    if (Object.keys(source.weights).some(id => !vertices.has(id)) || source.morphs.some(m => Object.keys(m.deltas).some(id => !vertices.has(id)))) throw new Error('Needs Rebind: native weight/corrective vertex is missing.')
    const posed = nativeBoneMatrices(source.bones), identity = new Matrix4().elements
    const transforms = new Map(source.bones.map(b => [b.id, posed.get(b.id)!.clone().multiply(new Matrix4().fromArray(source.bind.inverseBind[b.id]))]))
    const exactRest = new Set(Array.from(transforms).filter(([, m]) => m.elements.every((v, i) => Math.abs(v - identity[i]) <= 1e-12)).map(([id]) => id))
    const morphs = source.morphs.map(m => { const d = m.driver, angle = d && source.bones.find(b => b.id === d.boneId)!.poseDelta.rotation[d.axis]; return { ...m, amount: m.weight * (d ? Math.max(0, Math.min(1, ((angle as number) - d.from) / (d.to - d.from))) : 1) } }).filter(m => m.amount)
    return deformPolyStage(input, (p, id) => {
      const rest = new Vector3(p.x, p.y, p.z)
      for (const morph of morphs) { const d = Object.hasOwn(morph.deltas, id) && morph.deltas[id]; if (d) rest.addScaledVector(new Vector3(d.x, d.y, d.z), morph.amount) }
      const weights = Object.hasOwn(source.weights, id) ? source.weights[id] : undefined
      if (!weights || weights.every(w => exactRest.has(w.boneId))) return { x: rest.x, y: rest.y, z: rest.z }
      const result = new Vector3()
      for (const w of weights) result.addScaledVector(rest.clone().applyMatrix4(transforms.get(w.boneId)!), w.weight)
      return { x: result.x, y: result.y, z: result.z }
    }, 'Native Skin')
  }
}
