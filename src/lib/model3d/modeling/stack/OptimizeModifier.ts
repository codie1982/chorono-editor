import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { optimizeNative, type OptimizeSettings } from '../optimize/native'
import { targetTriangles } from '../optimize/target'

/** Version 1 Mesh Optimize. Applies before Skin, never per pose. The retained
 * source owns only settings and optional fingerprint-bound logical faces. */
export class OptimizeModifier extends PolyModifier {
  readonly descriptor={type:'optimize',label:'Mesh Optimize',category:'Modeling',fields:[],addable:true} as const
  /** Shape and numeric validation also runs for bypassed rows. */
  validate() {
    const settings=this.settings as OptimizeSettings
    const {faceIds,inputFingerprint}=settings
    targetTriangles(settings,8192)
    if(Object.keys(settings).some(k=>!['mode','target','error','faceIds','inputFingerprint'].includes(k)) ||
      !Array.isArray(faceIds) || faceIds.length>8192 || faceIds.some(id=>typeof id!=='string'||!id.length||id.length>160) ||
      new Set(faceIds).size!==faceIds.length || typeof inputFingerprint!=='string' || inputFingerprint.length>2_000_000 ||
      Boolean(faceIds.length)!==Boolean(inputFingerprint)) throw Error('Invalid Mesh Optimize face binding.')
  }
  /** Synchronous bounded Edit Poly path. Dense imports use the isolated worker. */
  protected evaluate(input:PolyStage) {
    return optimizeNative(input,this.settings as OptimizeSettings,this.id)
  }
}
