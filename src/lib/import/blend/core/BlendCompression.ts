import { Gunzip } from 'fflate'
import { Decompress as ZstdDecompress } from 'fzstd'

export type BlendEncoding = 'raw' | 'gzip' | 'zstd'

/** Detect content by bytes. Output is bounded before every retained chunk;
 * callers should run this in a Worker for large files. Neither codec invokes
 * Blender, executes file content or follows paths embedded in the archive. */
export function decodeBlendBytes(input: Uint8Array, maxOutputBytes = 256 * 1024 * 1024): { bytes: Uint8Array; encoding: BlendEncoding } {
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 17) throw new RangeError('Invalid BLEND output limit.')
  const raw = input.length >= 7 && String.fromCharCode(...Array.from(input.subarray(0, 7))) === 'BLENDER'
  if (raw) {
    if (input.length > maxOutputBytes) throw new RangeError('BLEND file exceeds output limit.')
    return { bytes: input, encoding: 'raw' }
  }
  const gzip = input[0] === 0x1f && input[1] === 0x8b
  const zstd = input[0] === 0x28 && input[1] === 0xb5 && input[2] === 0x2f && input[3] === 0xfd
  if (!gzip && !zstd) throw new Error('Unknown BLEND binary signature.')
  const chunks: Uint8Array[] = []
  let total = 0
  const append = (chunk: Uint8Array) => {
    if (chunk.length > maxOutputBytes - total) throw new RangeError('Decompressed BLEND exceeds output limit.')
    total += chunk.length
    chunks.push(chunk)
  }
  if (gzip) {
    const decoder = new Gunzip(chunk => append(chunk))
    for (let offset = 0; offset < input.length; offset += 1024 * 1024) {
      decoder.push(input.subarray(offset, offset + 1024 * 1024), offset + 1024 * 1024 >= input.length)
    }
  } else {
    const decoder = new ZstdDecompress(chunk => append(chunk))
    for (let offset = 0; offset < input.length; offset += 1024 * 1024) {
      decoder.push(input.subarray(offset, offset + 1024 * 1024), offset + 1024 * 1024 >= input.length)
    }
  }
  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length }
  if (output.length < 7 || String.fromCharCode(...Array.from(output.subarray(0, 7))) !== 'BLENDER') throw new Error('Compressed payload is not a BLEND file.')
  return { bytes: output, encoding: gzip ? 'gzip' : 'zstd' }
}
