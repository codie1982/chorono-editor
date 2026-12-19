import { encodeVideo,videoCapabilities } from '../../../../packages/desktop/render/videoEncoder.cjs'
import { deliveryHeader,validateMix } from './videoDelivery'
import { execFile } from 'node:child_process'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { access, mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises'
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
  return { version, encoder:'FFmpeg', profiles:await videoCapabilities(directory) }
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
  title: string, fps: number, disconnect: AbortSignal, header?:string): Promise<Response> {
  if (active) throw new Error('Chorono Render is finishing another video.')
  const delivery=header===undefined?undefined:deliveryHeader(header,bytes)
  const archiveSize=bytes-(delivery?.wavBytes??0)
  const audio=delivery?.wavBytes?Buffer.alloc(delivery.wavBytes):undefined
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
    const archive = join(folder, 'frames.zip'), video = join(folder, 'video.'+(delivery?.profile.format??'mp4'))
    let received = 0
    const input = Readable.from(body as unknown as AsyncIterable<Uint8Array>)
    await pipeline(input, new Transform({ transform(chunk: Buffer, _encoding, callback) {
      const start=received
      received += chunk.length
      if (received > bytes) callback(new Error('PNG sequence length exceeds its declaration.'))
      else {
        const length=Math.max(0,Math.min(chunk.length,archiveSize-start))
        if(audio && length<chunk.length)chunk.copy(audio,Math.max(0,start-archiveSize),length)
        callback(null,chunk.subarray(0,length))
      }
    } }), createWriteStream(archive, { mode: 0o600, flags: 'wx' }), { signal })
    if (received !== bytes) throw new Error('Incomplete PNG sequence upload.')
    const asset = await importSequence(runtime, { archive, directory: folder, title, fps }, signal)
    if (asset.width % 2 || asset.height % 2) throw new Error('Video requires even dimensions.')
    if(delivery) {
      if(asset.frameCount!==Math.max(1,Math.ceil(delivery.durationMs*fps/1000-1e-9)))throw new Error('Video and selected duration differ.')
      const wav=audio?join(folder,'mix.wav'):undefined
      if(audio&&wav) {
        validateMix(audio,delivery.sampleRate!)
        await writeFile(wav,audio,{signal,mode:0o600,flag:'wx'})
      }
      await encodeVideo(runtime,{...asset,imported:true,from:1,rate:String(fps),wav},video,
        delivery.profile.format,delivery.profile,signal)
    } else try {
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
    if (size < 32 || size > maxVideoBytes) throw new Error('Video output is empty or exceeds the delivery size limit.')
    const file = await open(video, 'r')
    const signature = Buffer.alloc(12)
    try { await file.read(signature, 0, signature.length, 0) } finally { await file.close() }
    if (delivery?.profile.format==='webm'?signature.readUInt32BE(0)!==0x1a45dfa3:signature.toString('ascii',4,8)!=='ftyp')
      throw new Error('Unexpected video container.')
    const read = createReadStream(video, { signal })
    // Delay observable EOF until disposal so an immediate second download
    // cannot see a busy slot belonging to a fully consumed response.
    let disposal:Promise<void>|undefined
    const release=()=>disposal??=clean()
    const iterator=read[Symbol.asyncIterator]()
    read.once('close',()=>{void release().catch(console.error)})
    const stream=new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const item=await iterator.next()
          if(item.done){await release();controller.close()}
          else controller.enqueue(item.value)
        }catch(error){await release();controller.error(error)}
      },
      async cancel(){read.destroy();await iterator.return?.();await release()},
    })
    streamed = true
    return new Response(stream, { headers: {
      'Cache-Control': 'no-store', 'Content-Type': delivery?.profile.mime??'video/mp4', 'Content-Length': String(size),
      'X-Chorono-Frames': String(asset.frameCount),
      'X-Chorono-Codec':delivery?.profile.codec??'h264','X-Chorono-Audio':String(delivery?.sampleRate??0),
    } })
  } finally { if (!streamed) await clean() }
}
