import { execFile } from 'node:child_process'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { access, mkdtemp, open, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { Worker } from 'node:worker_threads'

const maxVideoBytes = 128 * 1024 ** 2
let active = false

/** Use AVFoundation on macOS and the packaged FFmpeg on Windows and Linux. */
function encoderPath(directory: string) {
  return process.platform === 'darwin' ? join(directory, 'encodeSequence')
    : join(directory, 'native', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
}

/** The Electron launcher supplies the packaged paths; renderer requests cannot
 * choose executables. Probe only packaged files, without using a companion or PATH. */
export async function integratedRenderCapabilities(directory: string) {
  await Promise.all([access(encoderPath(directory), constants.X_OK), access(join(directory, 'importSequence.mjs'))])
  const version = (await readFile(join(directory, 'version.txt'), 'utf8')).trim()
  if (!/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) throw new Error('Bundled Chorono Render version is invalid.')
  return { version, encoder: process.platform === 'darwin' ? 'AVFoundation H.264' : 'FFmpeg H.264' }
}

type Sequence = { width: number; height: number; frameCount: number; directory: string }

/** Import the validated PNGs off the server event loop. Cancellation waits for
 * worker termination before job storage can be removed. */
function importSequence(runtime: string, data: object, signal: AbortSignal): Promise<Sequence> {
  signal.throwIfAborted()
  const worker = new Worker(join(runtime, 'importSequence.mjs'), { workerData: data })
  return new Promise((resolve, reject) => {
    let result: (Sequence & { error?: string }) | undefined
    let failure: Error | undefined
    const cancel = () => { void worker.terminate() }
    signal.addEventListener('abort', cancel, { once: true })
    worker.on('message', value => { result = value })
    worker.once('error', error => { failure = error })
    worker.once('exit', code => {
      signal.removeEventListener('abort', cancel)
      if (signal.aborted) reject(signal.reason)
      else if (failure || code !== 0 || !result || result.error) reject(failure ?? new Error(result?.error ?? 'Chorono Render worker stopped.'))
      else resolve(result)
    })
  })
}

/** Own one integrated encoding job and its private storage. Limit actual
 * upload bytes before writing, and verify the completed MP4 before streaming
 * it. Streaming owns cleanup until complete or cancelled. Exceptions release
 * storage and the job slot after the worker/native process has settled. */
export async function finishIntegratedVideo(runtime: string, body: ReadableStream<Uint8Array>, bytes: number,
  title: string, fps: number, disconnect: AbortSignal): Promise<Response> {
  if (active) throw new Error('Chorono Render is finishing another video.')
  active = true
  const signal = AbortSignal.any([disconnect, AbortSignal.timeout(115_000)])
  let folder: string | undefined
  let streamed = false
  const clean = async () => {
    try { if (folder) await rm(folder, { recursive: true, force: true }) }
    finally { active = false }
  }
  try {
    folder = await mkdtemp(join(tmpdir(), 'chorono-render-2d-'))
    const archive = join(folder, 'frames.zip'), video = join(folder, 'video.mp4')
    let received = 0
    const input = Readable.from(body as unknown as AsyncIterable<Uint8Array>)
    await pipeline(input, new Transform({ transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (received > bytes) callback(new Error('PNG sequence length exceeds its declaration.'))
      else callback(null, chunk)
    } }), createWriteStream(archive, { mode: 0o600, flags: 'wx' }), { signal })
    if (received !== bytes) throw new Error('Incomplete PNG sequence upload.')
    const asset = await importSequence(runtime, { archive, directory: folder, title, fps }, signal)
    if (asset.width % 2 || asset.height % 2) throw new Error('MP4 requires even dimensions.')
    try {
      const args = process.platform === 'darwin' ? [asset.directory, video,
        String(asset.width), String(asset.height), String(fps), String(asset.frameCount)]
        : ['-nostdin', '-loglevel', 'error', '-framerate', String(fps), '-start_number', '1',
          '-i', join(asset.directory, 'frame%03d.png'), '-frames:v', String(asset.frameCount),
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video]
      await promisify(execFile)(encoderPath(runtime), args, { signal, maxBuffer: 16_384 })
    } catch (error) {
      signal.throwIfAborted()
      const diagnostics = error instanceof Error && 'stderr' in error ? String(error.stderr).trim() : ''
      throw new Error(diagnostics || 'Chorono Render could not complete MP4 encoding.')
    }
    signal.throwIfAborted()
    const { size } = await stat(video)
    if (size < 32 || size > maxVideoBytes) throw new Error('MP4 output is empty or exceeds the delivery size limit.')
    const file = await open(video, 'r')
    const header = Buffer.alloc(12)
    try { await file.read(header, 0, header.length, 0) } finally { await file.close() }
    if (header.toString('ascii', 4, 8) !== 'ftyp') throw new Error('Encoder output is not an MP4 container.')
    const read = createReadStream(video, { signal })
    read.once('close', () => { void clean().catch(console.error) })
    streamed = true
    return new Response(Readable.toWeb(read) as unknown as BodyInit, { headers: {
      'Cache-Control': 'no-store', 'Content-Type': 'video/mp4', 'Content-Length': String(size),
      'X-Chorono-Frames': String(asset.frameCount),
    } })
  } finally { if (!streamed) await clean() }
}
