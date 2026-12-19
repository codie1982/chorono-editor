/** Measure the existing Desktop streaming path with 720 small rendered PNGs.
 * Scale input while reading to exercise actual UHD transport and encoding
 * without a 24 GB raw staging file. This is not a UHD rendering benchmark.
 * Run after v063-animated-sequence.mjs with the same capture directory. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import movies from '../../packages/desktop/render/movieFile.cjs'
import paths from '../../packages/desktop/render/toolPaths.cjs'

const [, , capture] = process.argv
assert(capture, 'Specify a directory with 720 rendered frames')
const profile = await mkdtemp(join(resolve(capture), 'uhd-'))
const runtime = resolve(process.env.CHORONO_TEST_VIDEO || 'build/integrated-render')
const width = 3840, height = 2160, fps = 24, frameCount = 720
const controller = new AbortController()
const start = performance.now()
const movie = await movies.beginMovieFile({ profile, runtime }, {
  version: 2, method: 'direct', destination: 'exports', format: 'mp4',
  width, height, fps, frameCount, startTimeMs: 0, durationMs: 30000,
}, controller.signal)
const input = spawn(paths.nativeTool(runtime, 'ffmpeg'), [
  '-v', 'error', '-filter_threads', '1', '-threads', '2', '-framerate', '24',
  '-start_number', '0', '-i', join(resolve(capture), 'frames', 'frame_%06d.png'),
  '-vf', 'scale=3840:2160:flags=bilinear', '-pix_fmt', 'rgba', '-threads', '2',
  '-frames:v', String(frameCount), '-f', 'rawvideo', 'pipe:1',
], { stdio: ['ignore', 'pipe', 'inherit'] })
const closed = once(input, 'close')
try {
  // Reuse the buffer only after movie.put acknowledges the complete frame.
  const frame = Buffer.alloc(width * height * 4)
  let offset = 0, index = 0
  for await (const chunk of input.stdout) {
    for (let i = 0; i < chunk.length;) {
      const n = chunk.copy(frame, offset, i)
      i += n
      offset += n
      if (offset < frame.length) continue
      await movie.put(index, frame, index * 1000 / fps)
      index++
      offset = 0
    }
  }
  assert.deepEqual(await closed, [0, null])
  assert.deepEqual([index, offset], [frameCount, 0])
  const output = await movie.finish()
  const elapsedMs = performance.now() - start
  const [video] = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames',
    '-show_streams', '-of', 'json', output.path])).streams
  assert.deepEqual([video.codec_name, video.width, video.height, +video.nb_read_frames,
    video.avg_frame_rate, +video.duration, output.stagedBytes], ['h264', width, height, frameCount, '24/1', 30, 0])
  console.log(JSON.stringify({ elapsedMs, width, height, fps, frameCount, bytes: output.movieBytes,
    path: output.path, stagedBytes: output.stagedBytes }))
} finally {
  controller.abort()
  if (input.exitCode === null) input.kill()
  await movie.dispose()
}
