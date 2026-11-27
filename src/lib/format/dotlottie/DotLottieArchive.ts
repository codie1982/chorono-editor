import type { ResourceAllocator } from '../../resources/budget'
import { BoundedBinaryReader, BoundedTextReader } from '../../resources/io'
import { checkImportExecution, type ImportExecution } from '../../import/resources/ImportExecution'
import { ZipReader, type ZipEntry } from '../../import/zip/ZipReader'
import { lottieRecord, type LottieRecord } from '../lottie/LottieProperties'
import { DOT_LOTTIE_ARCHIVE_BYTES, DOT_LOTTIE_JSON_BYTES, readDotLottieManifest, type DotLottieAnimation, type DotLottieManifest } from './DotLottieManifest'

export interface DotLottieContents {
  readonly manifest: DotLottieManifest
  readonly entries: ReadonlyMap<string, ZipEntry>
  withEntry<T>(entry: ZipEntry, work: (bytes: Uint8Array<ArrayBuffer>) => T | Promise<T>): Promise<T>
  withAnimation<T>(animation: DotLottieAnimation, work: (data: LottieRecord) => T | Promise<T>): Promise<T>
}

/** Opens one File through the shared ZIP and text owners. Input and entry data
 * remain borrowed during callbacks. No package cache, URL or editor mutation
 * is owned here. Invalid containers, abort and size refusal reject atomically. */
export class DotLottieArchive {
  private readonly binary: BoundedBinaryReader
  private readonly text: BoundedTextReader
  private readonly zip: ZipReader

  /** Reuse the host budget when provided. Reader limits apply to actual bytes. */
  constructor(budget?: ResourceAllocator) {
    this.binary = new BoundedBinaryReader({ budget, maxBytes: DOT_LOTTIE_ARCHIVE_BYTES })
    this.text = new BoundedTextReader({ budget, maxInputBytes: DOT_LOTTIE_JSON_BYTES })
    this.zip = new ZipReader({ budget, maxArchiveBytes: DOT_LOTTIE_ARCHIVE_BYTES,
      maxEntryBytes: DOT_LOTTIE_JSON_BYTES })
  }

  /** Read the manifest before exposing choices. Decode only the selected
   * animation and entries requested by its consumer. Releases all byte leases
   * on success, failure or cancellation after callbacks actually settle. */
  async withContents<T>(file: File, work: (contents: DotLottieContents) => T | Promise<T>,
    execution?: ImportExecution): Promise<T> {
    const input = await this.binary.readResponse(new Response(file.stream(), {
      headers: { 'content-length': String(file.size) },
    }), execution)
    try {
      const entries = new Map(this.zip.readEntries(input.buffer).map(entry => [entry.name, entry]))
      const withEntry: DotLottieContents['withEntry'] = (entry, callback) =>
        this.zip.withEntry(input.buffer, entry, callback, execution)
      const withJson = <R>(name: string, callback: (value: unknown) => R | Promise<R>, cap = DOT_LOTTIE_JSON_BYTES) => {
        const entry = entries.get(name)
        if (!entry) throw new Error(`Missing dotLottie entry: ${name}.`)
        if (entry.uncompressedSize > cap) throw new RangeError(`dotLottie entry exceeds its byte limit: ${name}.`)
        return withEntry(entry, data => this.text.withBytes(data, text => callback(JSON.parse(text)),
          { ...execution, label: name }))
      }
      const manifest = await withJson('manifest.json', readDotLottieManifest, 1024 ** 2)
      for (const { id } of manifest.animations) {
        if (!entries.has(`${manifest.animationDir}/${id}.json`)) throw new Error(`Missing dotLottie animation: ${id}.`)
      }
      const result = await work({
        manifest, entries, withEntry,
        withAnimation: (animation, callback) => withJson(`${manifest.animationDir}/${animation.id}.json`,
          data => callback(lottieRecord(data))),
      })
      checkImportExecution(execution)
      return result
    } finally { input.release() }
  }
}
