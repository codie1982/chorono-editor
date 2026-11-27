import { BlendContainer, type BlendBlock } from './BlendContainer.js'

export interface DNAField {
  readonly name: string
  readonly rawName: string
  readonly type: string
  readonly offset: number
  readonly byteLength: number
  readonly pointer: boolean
  readonly dimensions: readonly number[]
}
export interface DNAStruct {
  readonly name: string
  readonly byteLength: number
  readonly fields: readonly DNAField[]
}
export interface BlendStructRef { readonly block: BlendBlock; readonly struct: DNAStruct; readonly offset: number }

/** Parses file-embedded SDNA, not compile-time Blender C structs. Offsets follow
 * encoded field sizes (including explicit DNA padding fields), and are checked
 * against TLEN. Unknown fields remain discoverable through the schema. */
export class BlendDNA {
  readonly structs: readonly DNAStruct[]
  readonly byName: ReadonlyMap<string, DNAStruct>
  constructor(readonly file: BlendContainer) {
    const dna = file.byCode.get('DNA1')?.[0]
    if (!dna) throw new Error('BLEND file has no DNA1 block.')
    const reader = file.binary, end = dna.payloadOffset + dna.size
    let offset = dna.payloadOffset
    const tag = (expected: string) => {
      if (reader.ascii(offset, 4) !== expected) throw new Error(`Invalid SDNA ${expected} tag.`)
      offset += 4
    }
    const strings = (count: number): string[] => {
      if (count > 1_000_000) throw new Error('SDNA string count limit exceeded.')
      const result: string[] = []
      for (let i = 0; i < count; i++) {
        if (offset >= end) throw new Error('Truncated SDNA string table.')
        let stop = offset
        while (stop < end && reader.u8(stop) !== 0) stop++
        if (stop === end) throw new Error('Unterminated SDNA string.')
        result.push(new TextDecoder().decode(reader.bytes.subarray(offset, stop)))
        offset = stop + 1
      }
      offset = dna.payloadOffset + ((offset - dna.payloadOffset + 3) & ~3)
      if (offset > end) throw new Error('SDNA alignment outside block.')
      return result
    }
    tag('SDNA'); tag('NAME')
    const nameCount = reader.u32(offset); offset += 4
    const names = strings(nameCount)
    tag('TYPE')
    const typeCount = reader.u32(offset); offset += 4
    const types = strings(typeCount)
    tag('TLEN')
    if (offset + 2 * typeCount > end) throw new Error('Truncated SDNA type lengths.')
    const lengths = Array.from({ length: typeCount }, (_, i) => reader.u16(offset + i * 2))
    offset = dna.payloadOffset + ((offset - dna.payloadOffset + 2 * typeCount + 3) & ~3)
    tag('STRC')
    const structCount = reader.u32(offset); offset += 4
    if (structCount > 100_000) throw new Error('SDNA struct count limit exceeded.')
    const structs: DNAStruct[] = []
    for (let i = 0; i < structCount; i++) {
      if (offset + 4 > end) throw new Error('Truncated SDNA struct.')
      const typeIndex = reader.u16(offset), fieldCount = reader.u16(offset + 2); offset += 4
      if (typeIndex >= types.length || offset + fieldCount * 4 > end) throw new Error('Invalid SDNA struct entry.')
      const fields: DNAField[] = []
      let fieldOffset = 0
      for (let j = 0; j < fieldCount; j++) {
        const fieldType = reader.u16(offset), fieldName = reader.u16(offset + 2); offset += 4
        if (fieldType >= types.length || fieldName >= names.length) throw new Error('Invalid SDNA field index.')
        const rawName = names[fieldName]
        const dimensions = Array.from(rawName.matchAll(/\[(\d+)\]/g), match => Number(match[1]))
        if (dimensions.some(value => !Number.isSafeInteger(value) || value < 1)) throw new Error('Invalid SDNA array dimension.')
        const count = dimensions.reduce((product, value) => product * value, 1)
        const pointer = rawName.includes('*')
        const byteLength = (pointer ? file.header.pointerSize : lengths[fieldType]) * count
        if (!Number.isSafeInteger(byteLength) || byteLength < 0) throw new Error('Invalid SDNA field length.')
        const name = rawName.replace(/\[[^\]]*\]/g, '').replace(/[()*]/g, '')
        fields.push({ name, rawName, type: types[fieldType], offset: fieldOffset, byteLength, pointer, dimensions })
        fieldOffset += byteLength
      }
      if (fieldOffset > lengths[typeIndex]) throw new Error(`SDNA struct ${types[typeIndex]} exceeds TLEN.`)
      structs.push({ name: types[typeIndex], byteLength: lengths[typeIndex], fields })
    }
    this.structs = structs
    this.byName = new Map(structs.map(struct => [struct.name, struct]))
  }

  /** A block may contain multiple consecutive instances of its SDNA struct. */
  ref(block: BlendBlock, index = 0, relativeOffset = 0): BlendStructRef {
    const struct = this.structs[block.sdnaIndex]
    if (!struct || !Number.isSafeInteger(index) || index < 0 || index >= block.count) throw new Error('Invalid BLEND struct reference.')
    const offset = relativeOffset + index * struct.byteLength
    if (offset < 0 || offset + struct.byteLength > block.size) throw new RangeError('BLEND struct exceeds block payload.')
    return { block, struct, offset }
  }

  /** Read a primitive, pointer, inline struct or fixed array by SDNA field path. */
  readField(ref: BlendStructRef, path: string): unknown {
    const [head, ...tail] = path.split('.')
    const field = ref.struct.fields.find(candidate => candidate.name === head)
    if (!field) return undefined
    const offset = ref.block.payloadOffset + ref.offset + field.offset
    if (ref.offset + field.offset + field.byteLength > ref.block.size) throw new RangeError('BLEND field exceeds block payload.')
    const binary = this.file.binary
    if (field.pointer) {
      const count = field.dimensions.reduce((n, d) => n * d, 1)
      if (tail.length) throw new Error('Dereference pointers explicitly.')
      return count === 1 ? binary.pointer(offset, this.file.header.pointerSize)
        : Array.from({ length: count }, (_, i) => binary.pointer(offset + i * this.file.header.pointerSize, this.file.header.pointerSize))
    }
    const nested = this.byName.get(field.type)
    if (nested) {
      if (field.dimensions.length) throw new Error('Use readStructArray for inline struct arrays.')
      return tail.length ? this.readField({ ...ref, struct: nested, offset: ref.offset + field.offset }, tail.join('.'))
        : { ...ref, struct: nested, offset: ref.offset + field.offset }
    }
    if (tail.length) return undefined
    const count = field.dimensions.reduce((n, d) => n * d, 1)
    if (field.type === 'char' && field.dimensions.length) return binary.cString(offset, field.byteLength)
    const width = count ? field.byteLength / count : 0
    const read = (at: number): unknown => {
      switch (field.type) {
        case 'char': case 'int8_t': return binary.view.getInt8(at)
        case 'uchar': case 'uint8_t': return binary.u8(at)
        case 'short': case 'int16_t': return binary.i16(at)
        case 'ushort': case 'uint16_t': return binary.u16(at)
        case 'int': case 'int32_t': return binary.i32(at)
        case 'uint': case 'uint32_t': return binary.u32(at)
        case 'int64_t': return binary.i64(at)
        case 'uint64_t': return binary.u64(at)
        case 'float': return binary.f32(at)
        case 'double': return binary.f64(at)
        default: return binary.bytes.subarray(at, at + width)
      }
    }
    return count === 1 ? read(offset) : Array.from({ length: count }, (_, i) => read(offset + i * width))
  }

  /** Resolve a stored old address to a typed block reference when possible. */
  resolve(address: bigint): BlendStructRef | undefined {
    const target = this.file.resolve(address)
    if (!target || !this.structs[target.block.sdnaIndex]) return undefined
    return this.ref(target.block, 0, target.relativeOffset)
  }
}
