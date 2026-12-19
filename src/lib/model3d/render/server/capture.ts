import { pointSamples, PointTrackCapture } from './pointTracks'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { digest, type Settings } from './client'

export type Capture = {
  capture(timeMs: number, width: number, height: number): Promise<Uint8Array>
  release(): void
}
export type Prepare = (startMs: number, fps: number, frames: number, signal: AbortSignal) => Promise<Capture>

type Node = { matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; camera?: number
  mesh?: number; weights?: number[]; extensions?: { KHR_lights_punctual?: { light:number } } }
type Path = 'translation' | 'rotation' | 'scale' | 'weights'
type Track = { node: number; path: Path; values: number[]; size: number }
type Document = {
  nodes: Node[]; meshes: { weights?: number[] }[]; buffers: { byteLength: number }[]
  accessors: object[]; bufferViews: object[]; animations?: object[]
}
const limit = 256 * 1024 ** 2

/** Read trusted GLTFExporter output only. Public asset admission has a
 * different budget, extension list and lifetime than these frozen captures. */
function split(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.length > limit) throw Error('Scene exceeds 256 MiB.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const end = 20 + view.getUint32(12,true)
  if (view.getUint32(0,true) !== 0x46546c67 || end + 8 >= bytes.length || view.getUint32(end + 4,true) !== 0x004e4942)
    throw Error('Expected a captured GLB with embedded geometry.')
  const doc: Document = JSON.parse(new TextDecoder().decode(bytes.subarray(20,end)))
  return { doc, binary:bytes.subarray(end + 8) }
}

/** Capture node transforms in local glTF coordinates. The CPU reader uses
 * the first camera's saved view, so reject changes it cannot reproduce. */
function pose(doc: Document) {
  const values = new Map<string, number[]>()
  doc.nodes.forEach((node, index) => {
    if (node.camera !== undefined || node.extensions?.KHR_lights_punctual) return
    const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3(1,1,1)
    if (node.matrix) new Matrix4().fromArray(node.matrix).decompose(position,rotation,scale)
    else {
      if (node.translation) position.fromArray(node.translation)
      if (node.rotation) rotation.fromArray(node.rotation)
      if (node.scale) scale.fromArray(node.scale)
    }
    delete node.matrix
    node.translation = position.toArray()
    node.rotation = rotation.toArray()
    node.scale = scale.toArray()
    const weights = node.weights ?? (node.mesh !== undefined ? doc.meshes[node.mesh]?.weights : undefined)
    if (weights) node.weights = weights
    for (const path of ['translation','rotation','scale','weights'] as const) {
      if (node[path]) values.set(index + '/' + path,node[path])
    }
  })
  const signature = JSON.stringify({ ...doc, nodes:doc.nodes.map(node => {
    if (node.camera !== undefined || node.extensions?.KHR_lights_punctual) return node
    const { translation,rotation,scale,weights,...fixed } = node
    return { ...fixed, count:weights?.length }
  }), meshes:doc.meshes.map(({weights,...mesh}) => mesh) })
  return { values, signature }
}

/** Append only changed STEP channels to one shared mesh buffer. Half-frame
 * boundaries prevent float32 time rounding from selecting the previous pose. */
function animation(doc: Document, binary: Uint8Array, tracks: Track[], count: number, fps: number) {
  const chunks: Uint8Array[] = [binary]
  let length = binary.length
  const accessor = (data: Float32Array, width: number, time = false) => {
    const bufferView = doc.bufferViews.push({ buffer:0, byteOffset:length, byteLength:data.byteLength }) - 1
    chunks.push(new Uint8Array(data.buffer))
    length += data.byteLength
    return doc.accessors.push({ bufferView, componentType:5126, type:width === 1 ? 'SCALAR' : 'VEC' + width,
      count:data.length / width, ...(time && { min:[0], max:[data[data.length-1]] }) }) - 1
  }
  if (tracks.length) {
    const times = Float32Array.from({ length:count },(_,i) => Math.max(0,i - 0.5) / fps)
    const input = accessor(times,1,true)
    doc.animations = [{ name:'Chorono Render', channels:tracks.map(({node,path},sampler) => ({ sampler,target:{node,path} })),
      samplers:tracks.map(track => ({ input, interpolation:'STEP',
        output:accessor(new Float32Array(track.values),track.path === 'weights' ? 1 : track.size) })) }]
  }
  doc.buffers[0].byteLength = length
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const padded = Math.ceil(json.length / 4) * 4
  if (28 + padded + length > limit) throw Error('Animation exceeds 256 MiB.')
  const result = new Uint8Array(28 + padded + length)
  const view = new DataView(result.buffer)
  ;[0x46546c67,2,result.length,padded,0x4e4f534a].forEach((n,i) => view.setUint32(i*4,n,true))
  result.fill(32,20,20+padded)
  result.set(json,20)
  view.setUint32(20+padded,length,true)
  view.setUint32(24+padded,0x004e4942,true)
  let offset = 28 + padded
  for (const chunk of chunks) { result.set(chunk,offset); offset += chunk.length }
  return result
}

/** Lease one editor revision. Evaluate at exact millisecond times and store
 * only changes. Refuse changing geometry, projection, unsupported lights or materials
 * instead of rendering an incorrect repeated frame. Always release the lease. */
export async function captureScene(prepare: Prepare, settings: Settings, startMs: number, signal: AbortSignal,
  report: (completed: number) => void, supportsPointTracks?: () => Promise<boolean>) {
  const { width,height,frames,fps } = settings
  const capture = await prepare(startMs,fps,frames,signal)
  try {
    const take = async (i: number) => {
      signal.throwIfAborted()
      const bytes = new Uint8Array(await capture.capture(startMs + i * 1000 / fps,width,height))
      signal.throwIfAborted()
      report(i+1)
      return bytes
    }
    const first = await take(0)
    if (frames === 1) return first
    const { doc,binary } = split(first)
    const signatureDoc = structuredClone(doc)
    const points = new PointTrackCapture(pointSamples(signatureDoc))
    const basis = pose(signatureDoc)
    pose(doc)
    const hash = await digest(binary)
    const tracks = new Map<string,Track>()
    let size = binary.length
    for (let i = 1; i < frames; i++) {
      const frame = split(await take(i))
      const point = pointSamples(frame.doc)
      const sample = pose(frame.doc)
      if (sample.signature !== basis.signature || await digest(frame.binary) !== hash)
        throw Error('Server animation needs fixed geometry, materials, camera and lights. Use local render for this sequence.')
      points.append(point)
      for (const [key,value] of Array.from(sample.values)) {
        const initial = basis.values.get(key)!
        let track = tracks.get(key)
        if (!track && value.every((n,k) => n === initial[k])) continue
        if (!track) {
          const [node,path] = key.split('/')
          size += frames * value.length * 4
          if (size > limit) throw Error('Animation exceeds 256 MiB.')
          track = { node:Number(node), path:path as Path, size:value.length, values:[] }
          for (let n = 0; n < i; n++) track.values.push(...initial)
          tracks.set(key,track)
        }
        track.values.push(...value)
      }
    }
    signal.throwIfAborted()
    const animatedLights = points.changed && points.finish(doc, fps, await supportsPointTracks?.() === true)
    signal.throwIfAborted()
    return tracks.size || animatedLights ? animation(doc,binary,Array.from(tracks.values()),frames,fps) : first
  } finally { capture.release() }
}

/** Mirror the live native scanline and frame limit in the range inspector. */
export function maxFrames(width: number, height: number) {
  return Math.min(1800, Math.floor(4096 * 1024 ** 2 / (width * height * 24 + height + 1024)))
}
