import type { FaceChannel, ModelFaceSettings } from '../modelFaceSource'

export type HelperId = `helper_${string}`
export type InputId = `input_${string}`
export type FaceKey = FaceChannel | HelperId | InputId
export interface FaceControl {
  readonly kind: 'slider' | 'button'
  readonly name: string
}

/** Fixed-topology ellipsoid, stored in mesh bind space. Matrix columns map
 * unit brush coordinates to the decoded primitive. Motion is in half axes
 * (percent). Closure scales local Y about the horizontal centre line. */
export interface FaceHelper {
  readonly name: string
  readonly nodeId: string
  readonly meshId: string
  readonly vertexCount: number
  readonly triangle: number
  readonly frame: readonly number[]
  readonly strength: number
  readonly falloff: number
  readonly close: number
  readonly x: number
  readonly y: number
  readonly z: number
}

/** Keep path syntax independent of display labels. */
export function isHelperId(key: string): key is HelperId {
  return /^helper_[a-f0-9]{32}$/.test(key)
}

/** Only authored, bounded identifiers can appear in animated paths. */
export function helperIds(face?: ModelFaceSettings): HelperId[] {
  return Object.keys(face?.helpers ?? {}).filter(isHelperId)
}

/** Recognize only stable scalar input leaves. */
export function isInputId(key:string): key is InputId {
  return /^input_[a-f0-9]{32}$/.test(key)
}

/** Slider/button sources have no implicit dependency on a helper. */
export function inputIds(face?:ModelFaceSettings): InputId[] {
  return Object.keys(face?.inputs ?? {}).filter(isInputId)
}

const nameOk = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 60
const range = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi

/** Check a column-major affine frame without importing Three into validation. */
function validFrame(m: readonly number[]) {
  if (!Array.isArray(m) || m.length !== 16 || m.some(v => !range(v,-1e9,1e9))
      || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return false
  const det = m[0]*(m[5]*m[10]-m[6]*m[9]) - m[4]*(m[1]*m[10]-m[2]*m[9]) + m[8]*(m[1]*m[6]-m[2]*m[5])
  return Math.abs(det) > 1e-12 * Math.max(...[0,4,8].map(i=>Math.hypot(m[i],m[i+1],m[i+2])))**3
}

/** Validate portable fields and references before any allocation or sampling. */
export function assertHelpers(face: ModelFaceSettings) {
  const helpers = face.helpers
  if (helpers !== undefined && (!helpers || typeof helpers !== 'object' || Array.isArray(helpers)
    || Object.keys(helpers).length > 32 || Object.keys(helpers).some(k=>!isHelperId(k))))
    throw Error('Use up to 32 uniquely identified face helpers.')
  for (const id of helperIds(face)) {
    const h = helpers![id]
    if (!h || Object.keys(h).length !== 12 || !nameOk(h.name) || typeof h.nodeId !== 'string' || !/^n\d+$/.test(h.nodeId)
      || typeof h.meshId !== 'string' || !/^g\d+$/.test(h.meshId) || !Number.isSafeInteger(h.vertexCount) || h.vertexCount < 3
      || !Number.isSafeInteger(h.triangle) || h.triangle < 0 || !validFrame(h.frame)
      || !range(h.strength,1,100) || !range(h.falloff,1,100) || !range(h.close,-100,100)
      || [h.x,h.y,h.z].some(n=>!range(n,-200,200)) || !range(face.values[id],0,1))
      throw Error('Invalid face helper binding or weight.')
  }
  const inputs = face.inputs
  if (inputs !== undefined && (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)
    || Object.keys(inputs).length > 64 || Object.keys(inputs).some(k=>!isInputId(k))))
    throw Error('Use up to 64 named face inputs.')
  for (const id of inputIds(face)) {
    const c = inputs![id]
    if (!c || Object.keys(c).length !== 2 || !nameOk(c.name) || (c.kind !== 'slider' && c.kind !== 'button')
      || !range(face.values[id],0,1)) throw Error('Invalid face input.')
  }
}

/** Upsert a single binding. Editing preserves its path and sampled value. */
export function bindHelper(face: ModelFaceSettings, id: HelperId, helper: FaceHelper): ModelFaceSettings {
  return {...face, helpers: {...face.helpers,[id]:helper}, values: {...face.values,[id]:face.values[id] ?? 0}}
}

/** Removing one endpoint never silently reassigns another widget. */
export function removeEndpoint(face:ModelFaceSettings,id:HelperId|InputId): ModelFaceSettings {
  const helpers = {...face.helpers}, inputs = {...face.inputs}, values = {...face.values}
  if (isHelperId(id)) delete helpers[id]
  else delete inputs[id]
  delete values[id]
  return {...face,helpers,inputs,values}
}
