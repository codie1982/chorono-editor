/** Private GLB 2 adapter. The document has already passed container checks.
 * Keep stable accessor IDs, including skin, animation and morph references. */
type Header = Record<string, any>
const dimensions: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
const arrays = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }

/** Borrow one packed typed view. Reject unsupported layouts before WASM.
 * Offset arithmetic uses byte units and must fit both view and declared BIN. */
export function stream(doc: Header, bin: Uint8Array, id: number) {
  const a = doc.accessors[id], view = doc.bufferViews[a?.bufferView]
  const Type = arrays[a?.componentType as keyof typeof arrays], width = dimensions[a?.type]
  const start = a?.byteOffset ?? 0, offset = (view?.byteOffset ?? 0) + start
  if (!Number.isInteger(id) || !view || view.buffer !== 0 || !Object.hasOwn(arrays,a.componentType)
      || !Number.isInteger(width) || !a.count || a.sparse || view.extensions || !Number.isSafeInteger(start) || start < 0
      || offset % Type.BYTES_PER_ELEMENT || (view.byteStride !== undefined && view.byteStride !== width * Type.BYTES_PER_ELEMENT)
      || start + width * Type.BYTES_PER_ELEMENT * a.count > view.byteLength
      || offset + width * Type.BYTES_PER_ELEMENT * a.count > doc.buffers[0].byteLength) throw Error('Invalid, sparse or interleaved GLB accessor.')
  if (!(bin.buffer instanceof ArrayBuffer)) throw Error('Expected owned GLB buffer.')
  const data = new Type(bin.buffer, bin.byteOffset + offset, a.count * width)
  if (data instanceof Float32Array && !data.every(Number.isFinite)) throw Error('Non-finite GLB attribute.')
  return { a, data, width }
}

export type Stream = ReturnType<typeof stream>

/** Take original vertex rows in ascending source order. Joint IDs remain
 * categorical and normalized integer streams stay encoded without rounding. */
export function gather({ a, data, width }: Stream, ids: Uint32Array) {
  const result = data.slice(0, ids.length * width)
  const low = Array(width).fill(Infinity), high = Array(width).fill(-Infinity)
  for (let i = 0; i < ids.length; i++) for (let c = 0; c < width; c++) {
    const x = data[ids[i]*width+c]
    result[i*width+c] = x
    low[c] = Math.min(low[c], x)
    high[c] = Math.max(high[c], x)
  }
  a.count = ids.length
  if (a.min) a.min = low
  if (a.max) a.max = high
  return result
}

/** Rebuild BIN from live accessor and image bytes only. No byte offsets or
 * original asset bytes enter scene metadata. The input JSON is private. */
export function encodeDerived(doc: Header, bin: Uint8Array, streams: Stream[], images?:Map<number,Uint8Array>) {
  const parts: Uint8Array[] = []
  const views: Header[] = []
  let length = 0
  const push = (data: Uint8Array) => {
    parts.push(data)
    views.push({buffer:0, byteOffset:length, byteLength:data.length})
    length += (data.length+3)&~3
    return views.length-1
  }
  for (const { a, data } of streams) {
    a.bufferView = push(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
    a.byteOffset = 0
  }
  for (const [id,image] of (doc.images ?? []).entries()) {
    const view = doc.bufferViews[image.bufferView], offset = view.byteOffset ?? 0
    image.bufferView = push(images?.get(id) ?? bin.subarray(offset, offset + view.byteLength))
  }
  doc.bufferViews = views
  doc.buffers[0].byteLength = length
  return packGlb(doc,parts,length,views.map(view => view.byteOffset))
}

/** Assemble aligned JSON and BIN chunks from bounded borrowed parts. Offsets
 * are absolute bytes in BIN. Return a new, independent GLB. */
export function packGlb(doc: Header, parts: Uint8Array[], length:number, offsets:number[]) {
  const json = new TextEncoder().encode(JSON.stringify(doc)), header = (json.length+3)&~3
  if (28+header+length > 16*1024**2) throw Error('Derived model exceeds 16 MiB. Reduce textures separately or choose fewer triangles.')
  const output = new Uint8Array(28+header+length)
  const view = new DataView(output.buffer)
  ;[0x46546c67,2,output.length,header,0x4e4f534a].forEach((x,i)=>view.setUint32(i*4,x,true))
  output.fill(32,20,20+header)
  output.set(json,20)
  view.setUint32(20+header,length,true)
  view.setUint32(24+header,0x004e4942,true)
  parts.forEach((part,i)=>output.set(part,28+header+offsets[i]))
  return output.buffer
}
