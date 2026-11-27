import { describe, expect, it } from 'vitest'
import { gzipSync } from 'fflate'
import { BlendContainer } from './BlendContainer'
import { BlendDNA } from './BlendDNA'
import { decodeBlendBytes } from './BlendCompression'

const encoder = new TextEncoder()
function sdna(): Uint8Array {
  const out: number[] = []
  const ascii = (s: string) => { out.push(...Array.from(encoder.encode(s))) }
  const u16 = (n: number) => { out.push(n & 255, n >> 8) }
  const u32 = (n: number) => { u16(n & 65535); u16(n >> 16) }
  const align = () => { while (out.length % 4) out.push(0) }
  ascii('SDNANAME'); u32(2); ascii('*parent\0name[8]\0'); align()
  ascii('TYPE'); u32(2); ascii('char\0Object\0'); align()
  ascii('TLEN'); u16(1); u16(16); align()
  ascii('STRC'); u32(1); u16(1); u16(2); u16(1); u16(0); u16(0); u16(1)
  return Uint8Array.from(out)
}
function fixture(format: 0 | 1, repeatedData = false): Uint8Array {
  const header = encoder.encode(format ? 'BLENDER17-01v0500' : 'BLENDER-v450')
  const headLength = format ? 32 : 24
  const object = new Uint8Array(16); object.set(encoder.encode('Cube'), 8)
  const blocks = [{ code: 'OB\0\0', data: object, address: BigInt(0x1000), sdna: 0, count: 1 },
    ...(repeatedData ? [
      { code: 'DATA', data: Uint8Array.of(1, 2, 3, 4), address: BigInt(0x2000), sdna: 0, count: 1 },
      { code: 'OB\0\0', data: object, address: BigInt(0x3000), sdna: 0, count: 1 },
      { code: 'DATA', data: Uint8Array.of(5, 6, 7, 8), address: BigInt(0x2000), sdna: 0, count: 1 },
    ] : []),
    { code: 'DNA1', data: sdna(), address: BigInt(0), sdna: 0, count: 1 },
    { code: 'ENDB', data: new Uint8Array(), address: BigInt(0), sdna: 0, count: 0 }]
  const size = header.length + blocks.reduce((n, b) => n + headLength + b.data.length, 0)
  const bytes = new Uint8Array(size); bytes.set(header)
  const view = new DataView(bytes.buffer)
  let offset = header.length
  for (const block of blocks) {
    bytes.set(encoder.encode(block.code), offset)
    if (format) {
      view.setInt32(offset + 4, block.sdna, true)
      view.setBigUint64(offset + 8, block.address, true)
      view.setBigInt64(offset + 16, BigInt(block.data.length), true)
      view.setBigInt64(offset + 24, BigInt(block.count), true)
    } else {
      view.setUint32(offset + 4, block.data.length, true)
      view.setBigUint64(offset + 8, block.address, true)
      view.setInt32(offset + 16, block.sdna, true)
      view.setInt32(offset + 20, block.count, true)
    }
    offset += headLength; bytes.set(block.data, offset); offset += block.data.length
  }
  return bytes
}

describe('native BLEND container and SDNA', () => {
  for (const format of [0, 1] as const) it(`reads format ${format} without Blender`, () => {
    const file = new BlendContainer(fixture(format))
    const dna = new BlendDNA(file)
    const block = file.byCode.get('OB')![0]
    expect(file.header.formatVersion).toBe(format)
    expect(file.resolve(BigInt(0x1000))?.block).toBe(block)
    expect(dna.readField(dna.ref(block), 'name')).toBe('Cube')
    expect(dna.readField(dna.ref(block), 'parent')).toBe(BigInt(0))
    expect(dna.readField(dna.ref(block), 'missing')).toBeUndefined()
  })
  it('recognizes gzip by signature and bounds decompression', () => {
    const raw = fixture(1), compressed = gzipSync(raw)
    expect(decodeBlendBytes(compressed, 4096).bytes).toEqual(raw)
    expect(() => decodeBlendBytes(compressed, 32)).toThrow(/limit/)
  })
  it('recognizes a Zstandard frame without a Blender runtime', () => {
    const compressed = Uint8Array.from(Buffer.from('KLUv/QRYiQAAQkxFTkRFUjE3LTAxdjA1MDBpMou3', 'base64'))
    expect(new TextDecoder().decode(decodeBlendBytes(compressed).bytes)).toBe('BLENDER17-01v0500')
  })
  it('resolves reused DATA addresses in their ID owner scope', () => {
    const file = new BlendContainer(fixture(1, true))
    const owners = file.byCode.get('OB')!, data = file.byCode.get('DATA')!
    expect(file.resolve(BigInt(0x2000), owners[0])?.block).toBe(data[0])
    expect(file.resolve(BigInt(0x2000), owners[1])?.block).toBe(data[1])
    expect(() => file.resolve(BigInt(0x2000))).toThrow(/Ambiguous/)
  })
  it('rejects truncated and oversized block payloads', () => {
    const raw = fixture(1)
    expect(() => new BlendContainer(raw.subarray(0, 50))).toThrow()
    const corrupt = raw.slice(); new DataView(corrupt.buffer).setBigInt64(17 + 16, BigInt(999999), true)
    expect(() => new BlendContainer(corrupt)).toThrow(/outside/)
  })
})
