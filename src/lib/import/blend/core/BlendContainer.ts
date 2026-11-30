import { BlendBinary } from './BlendBinary.js'

export interface BlendHeader {
  readonly formatVersion: 0 | 1
  readonly blenderVersion: number
  readonly pointerSize: 4 | 8
  readonly littleEndian: boolean
  readonly byteLength: 12 | 17
  readonly blockHeaderLength: 20 | 24 | 32
}
export interface BlendBlock {
  readonly code: string
  readonly size: number
  readonly oldAddress: bigint
  readonly sdnaIndex: number
  readonly count: number
  readonly payloadOffset: number
}

/** Header/container reader following Blender's BLO_core_blend_header.hh and
 * BLO_core_bhead.hh. The 17-byte format version is independent of Blender's
 * application version. Blocks remain views into the original input. */
export class BlendContainer {
  readonly header: BlendHeader
  readonly binary: BlendBinary
  readonly blocks: readonly BlendBlock[]
  /** New Blender writers can reuse an old address for more than one block. */
  readonly byAddress = new Map<bigint, BlendBlock[]>()
  readonly byCode = new Map<string, BlendBlock[]>()
  /** DATA addresses belong to the preceding ID block, not to the whole file. */
  readonly ownerByBlock = new Map<BlendBlock, BlendBlock>()
  constructor(bytes: Uint8Array, maxBlocks = 2_000_000) {
    if (bytes.length < 12 || new BlendBinary(bytes, true).ascii(0, 7) !== 'BLENDER') throw new Error('Invalid BLEND signature.')
    this.header = readHeader(bytes)
    this.binary = new BlendBinary(bytes, this.header.littleEndian)
    const blocks: BlendBlock[] = []
    let offset = this.header.byteLength, foundEnd = false
    while (offset < bytes.length) {
      if (blocks.length >= maxBlocks) throw new Error('BLEND block limit exceeded.')
      // Old files may encode ENDB as only code + zero length.
      if (this.header.formatVersion === 0 && this.binary.ascii(offset, 4) === 'ENDB' && bytes.length - offset === 8) {
        if (this.binary.u32(offset + 4) !== 0) throw new Error('Invalid ENDB block.')
        foundEnd = true; offset += 8; break
      }
      this.binary.check(offset, this.header.blockHeaderLength)
      const code = this.binary.ascii(offset, 4).replace(/\0+$/, '')
      let size: number, oldAddress: bigint, sdnaIndex: number, count: number
      if (this.header.formatVersion === 1) {
        sdnaIndex = this.binary.i32(offset + 4)
        oldAddress = this.binary.u64(offset + 8)
        size = safeLength(this.binary.i64(offset + 16))
        count = safeLength(this.binary.i64(offset + 24))
      } else {
        size = this.binary.u32(offset + 4)
        oldAddress = this.binary.pointer(offset + 8, this.header.pointerSize)
        sdnaIndex = this.binary.i32(offset + 8 + this.header.pointerSize)
        count = this.binary.i32(offset + 12 + this.header.pointerSize)
        if (count < 0) throw new Error('Negative BLEND element count.')
      }
      const payloadOffset = offset + this.header.blockHeaderLength
      this.binary.check(payloadOffset, size)
      const block = { code, size, oldAddress, sdnaIndex, count, payloadOffset }
      blocks.push(block)
      if (oldAddress !== BigInt(0)) {
        const sameAddress = this.byAddress.get(oldAddress) ?? []
        sameAddress.push(block); this.byAddress.set(oldAddress, sameAddress)
      }
      const group = this.byCode.get(code) ?? []
      group.push(block); this.byCode.set(code, group)
      offset = payloadOffset + size
      if (code === 'ENDB') { foundEnd = true; break }
    }
    if (!foundEnd) throw new Error('BLEND file has no ENDB block.')
    this.blocks = blocks
    let owner: BlendBlock | undefined
    for (const block of blocks) {
      if (block.code !== 'DATA') owner = block
      else if (owner) this.ownerByBlock.set(block, owner)
    }
  }
  /** Resolve an old address within its ID owner. Blender permits DATA blocks
   * owned by different IDs to reuse the same address. Ambiguous matches fail;
   * file proximity is never used as a substitute for ownership. */
  resolve(address: bigint, owner?: BlendBlock): { block: BlendBlock; relativeOffset: number } | undefined {
    if (address === BigInt(0)) return undefined
    const ownerId = owner?.code === 'DATA' ? this.ownerByBlock.get(owner) : owner
    const permitted = (block: BlendBlock) => block.code !== 'DATA' || !ownerId || this.ownerByBlock.get(block) === ownerId
    const exact = (this.byAddress.get(address) ?? []).filter(permitted)
    const candidates = exact.length ? exact.map(block => ({ block, relativeOffset: 0 }))
      : this.blocks.filter(block => block.oldAddress < address && permitted(block)
        && address - block.oldAddress < BigInt(block.size))
        .map(block => ({ block, relativeOffset: safeLength(address - block.oldAddress) }))
    if (candidates.length > 1) throw new Error('Ambiguous BLEND pointer within ID owner.')
    return candidates[0]
  }
}

function safeLength(value: bigint): number {
  if (value < BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Unsafe BLEND 64-bit size or count.')
  return Number(value)
}

function readHeader(bytes: Uint8Array): BlendHeader {
  const marker = String.fromCharCode(bytes[7])
  if (marker === '-' || marker === '_') {
    const endian = String.fromCharCode(bytes[8]), version = String.fromCharCode(...Array.from(bytes.subarray(9, 12)))
    if (!['v', 'V'].includes(endian) || !/^\d{3}$/.test(version)) throw new Error('Invalid legacy BLEND header.')
    const pointerSize = marker === '-' ? 8 : 4
    return { formatVersion: 0, blenderVersion: Number(version), pointerSize, littleEndian: endian === 'v', byteLength: 12, blockHeaderLength: pointerSize === 8 ? 24 : 20 }
  }
  if (bytes.length < 17 || String.fromCharCode(...Array.from(bytes.subarray(7, 9))) !== '17'
    || bytes[9] !== 45 || String.fromCharCode(...Array.from(bytes.subarray(10, 12))) !== '01'
    || bytes[12] !== 118) throw new Error('Unsupported BLEND header format.')
  const version = String.fromCharCode(...Array.from(bytes.subarray(13, 17)))
  if (!/^\d{4}$/.test(version)) throw new Error('Invalid BLEND application version.')
  return { formatVersion: 1, blenderVersion: Number(version), pointerSize: 8, littleEndian: true, byteLength: 17, blockHeaderLength: 32 }
}
