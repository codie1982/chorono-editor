/** Bounded, endian-aware reads over an untrusted BLEND payload. The caller owns
 * the input bytes; this reader never copies a block or converts an unsafe 64-bit
 * value to Number. Offsets and lengths are validated before every access. */
export class BlendBinary {
  readonly bytes: Uint8Array
  readonly view: DataView
  constructor(bytes: Uint8Array, readonly littleEndian: boolean) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  check(offset: number, length: number): void {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset > this.bytes.length - length) {
      throw new RangeError(`BLEND read outside file at ${offset} + ${length}.`)
    }
  }
  ascii(offset: number, length: number): string {
    this.check(offset, length)
    return String.fromCharCode(...Array.from(this.bytes.subarray(offset, offset + length)))
  }
  u8(offset: number): number { this.check(offset, 1); return this.view.getUint8(offset) }
  u16(offset: number): number { this.check(offset, 2); return this.view.getUint16(offset, this.littleEndian) }
  i16(offset: number): number { this.check(offset, 2); return this.view.getInt16(offset, this.littleEndian) }
  u32(offset: number): number { this.check(offset, 4); return this.view.getUint32(offset, this.littleEndian) }
  i32(offset: number): number { this.check(offset, 4); return this.view.getInt32(offset, this.littleEndian) }
  u64(offset: number): bigint { this.check(offset, 8); return this.view.getBigUint64(offset, this.littleEndian) }
  i64(offset: number): bigint { this.check(offset, 8); return this.view.getBigInt64(offset, this.littleEndian) }
  f32(offset: number): number { this.check(offset, 4); return this.view.getFloat32(offset, this.littleEndian) }
  f64(offset: number): number { this.check(offset, 8); return this.view.getFloat64(offset, this.littleEndian) }
  pointer(offset: number, width: 4 | 8): bigint { return width === 8 ? this.u64(offset) : BigInt(this.u32(offset)) }
  cString(offset: number, maxLength: number): string {
    this.check(offset, maxLength)
    const end = this.bytes.indexOf(0, offset)
    const stop = end < 0 || end >= offset + maxLength ? offset + maxLength : end
    return new TextDecoder().decode(this.bytes.subarray(offset, stop))
  }
}
