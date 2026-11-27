import type { BlendDNA, BlendStructRef } from './core/index.js'

/** Uses the source struct's owner for local DATA pointers and each target's
 * DNA type to validate references before handing them to scene adapters. */
export class BlendGraph {
  constructor(readonly dna: BlendDNA) {}

  field(ref: BlendStructRef, path: string): unknown { return this.dna.readField(ref, path) }
  number(ref: BlendStructRef, path: string, fallback: number): number {
    const value = this.field(ref, path)
    if (value === undefined) return fallback
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid Blender field ${path}.`)
    return value
  }
  address(ref: BlendStructRef, path: string): bigint {
    const value = this.field(ref, path)
    return typeof value === 'bigint' ? value : BigInt(0)
  }
  text(ref: BlendStructRef, path: string): string {
    const value = this.field(ref, path)
    return typeof value === 'string' ? value : ''
  }
  vector(ref: BlendStructRef, path: string, fallback: number[]): number[] {
    const value = this.field(ref, path)
    if (value === undefined) return fallback
    if (!Array.isArray(value) || value.length !== fallback.length || !value.every(Number.isFinite)) throw new Error(`Invalid Blender vector ${path}.`)
    return value
  }
  target(ref: BlendStructRef, address: bigint, type?: string): BlendStructRef | undefined {
    const match = this.dna.file.resolve(address, ref.block)
    if (!match) return undefined
    const result = this.dna.ref(match.block, 0, match.relativeOffset)
    if (type && result.struct.name !== type) throw new Error(`Expected Blender ${type}, found ${result.struct.name}.`)
    return result
  }
  pointer(ref: BlendStructRef, path: string, type?: string): BlendStructRef | undefined {
    return this.target(ref, this.address(ref, path), type)
  }
  /** Walk an ID-local ListBase with a count limit and cycle detection. */
  *list(ref: BlendStructRef, path: string, type?: string): IterableIterator<BlendStructRef> {
    let address = this.address(ref, `${path}.first`)
    const last = this.address(ref, `${path}.last`)
    const seen = new Set<bigint>()
    let previous = BigInt(0)
    while (address) {
      if (seen.size >= 100_000 || seen.has(address)) throw new Error(`Invalid Blender list ${path}.`)
      seen.add(address)
      const item = this.target(ref, address, type)
      if (!item) throw new Error(`Missing Blender list item in ${path}.`)
      yield item
      previous = address
      address = this.address(item, 'next')
    }
    if (previous !== last) throw new Error(`Invalid Blender list tail for ${path}.`)
  }
  /** Read a raw array of file pointers after validating the source range. */
  pointerArray(ref: BlendStructRef, path: string, count: number): bigint[] {
    if (!Number.isSafeInteger(count) || count < 0 || count > 100_000) throw new Error(`Invalid Blender pointer count for ${path}.`)
    if (!count) return []
    const file = this.dna.file
    const target = file.resolve(this.address(ref, path), ref.block)
    const width = file.header.pointerSize
    if (!target || count * width > target.block.size - target.relativeOffset) throw new Error(`Invalid Blender pointer array ${path}.`)
    return Array.from({ length: count }, (_, index) => file.binary.pointer(target.block.payloadOffset + target.relativeOffset + index * width, width))
  }
}
