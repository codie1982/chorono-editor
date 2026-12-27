import { execFileSync } from 'node:child_process'
import { appendFile, mkdir, readFile, link } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

/** Inspect four 24-pose excerpts or three views of the 25-pose toy shot
 * at 1/3 real time. For fast1080 show both complete portrait shots at
 * native scale under a 72 px header, without the separate mask row. Retain exact pose order
 * without frame synthesis. The second row is the corresponding GPU alpha
 * in readback order, flipped vertically and displayed as dark ink on white.
 * Uses a new working directory on the same volume as the captured PNGs. */
const [root, out, mode] = process.argv.slice(2)
const tracking = mode === 'motion'
const toys = mode === 'plush'
const hd = mode === 'fast1080'
const count = hd ? 88 : toys ? 25 : 24
const crops = hd
  ? [[0, 0, 72]]
  : mode === 'fast'
    ? [
        [68, 139, 441],
        [137, 111, 69],
        [137, 54, 306],
        [138, 152, 455],
      ]
    : tracking
      ? [
          [78, 190, 175],
          [138, 168, 321],
          [219, 565, 127],
          [267, 282, 282],
        ]
      : toys
        ? [
            [219, 563, 117],
            [219, 208, 140],
            [219, 593, 306],
          ]
        : [
            [78, 184, 230],
            [137, 736, 28],
            [219, 536, 176],
            [267, 269, 264],
          ]
const frames = crops.length * count * 3
const dir = join(root, toys ? 'plush' : 'detail')
await mkdir(dir)
const plate = join(dir, 'matte.png')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8">
    <style>body{margin:0;background:#121823;color:#cfd8e8;font:24px -apple-system,sans-serif;display:flex}
    section{width:960px;box-shadow:inset 1px 0 #364050}header,aside{display:flex;align-items:center;
    justify-content:space-between;padding:0 34px}header{height:72px}aside{margin-top:480px;height:48px}
    b{font-size:32px;color:#ffbe74}section+section b{color:#66dfc9}</style>
    ${['Önce', 'Sonra']
      .map(
        (name) => `<section><header><b>${name}</b>1/3 hız</header>
      <aside>Kontur katmanı <span>2×</span></aside></section>`,
      )
      .join('')}</html>`)
  await page.screenshot({ path: plate })
} finally {
  await browser.close()
}

const args = [],
  graph = []
const axis = (k) =>
  crops
    .slice(1)
    .reduce((value, c, i) => `if(gte(n,${(i + 1) * count}),${c[k]},${value})`, String(crops[0][k]))
const crop = `crop=480:240:x='${axis(1)}':y='${axis(2)}',scale=960:480:flags=lanczos`
for (const [i, group] of ['Before', 'After'].entries()) {
  if (hd) {
    args.push('-framerate', '8', '-threads', '2', '-i', join(root, group, 'frames', 'frame_%06d.png'))
    graph.push(
      `[${i}:v]crop=960:1008:0:72[portrait${i}]`,
      `[${i ? 'left' : '2:v'}][portrait${i}]overlay=${960 * i}:72:format=rgb:repeatlast=1[${i ? 'pair' : 'left'}]`,
    )
    continue
  }
  const alpha = join(dir, group + '.gray')
  let n = 0
  for (const [start] of crops)
    for (let f = start; f < start + count; f++) {
      const source = join(root, group, 'frames', 'frame_' + String(f).padStart(6, '0') + '.png')
      await link(source, join(dir, group + String(n++).padStart(3, '0') + '.png'))
      await appendFile(alpha, await readFile(source + '.ink'))
    }
  args.push(
    '-framerate',
    '8',
    '-threads',
    '2',
    '-i',
    join(dir, group + '%03d.png'),
    '-f',
    'rawvideo',
    '-pixel_format',
    'gray',
    '-video_size',
    '1280x720',
    '-framerate',
    '8',
    '-i',
    alpha,
  )
  graph.push(
    `[${2 * i}:v]${crop}[full${i}]`,
    `[${2 * i + 1}:v]vflip,negate,${crop}[mask${i}]`,
    `[${i ? 'left' : '4:v'}][full${i}]overlay=${960 * i}:72:format=rgb:repeatlast=1[top${i}]`,
    `[top${i}][mask${i}]overlay=${960 * i}:600:format=rgb:repeatlast=1[${i ? 'pair' : 'left'}]`,
  )
}
graph.push('[pair]fps=24,scale=out_color_matrix=bt709,format=yuv420p[v]')
const file = join(out, hd ? 'Ada-Kontur-1080p.mp4' : toys ? 'Ada-Pelus-Yavas.mp4' : 'Ada-Kontur-Yavas.mp4')
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-nostdin',
  '-y',
  ...args,
  '-loop',
  '1',
  '-framerate',
  '8',
  '-i',
  plate,
  '-filter_complex_threads',
  '2',
  '-filter_complex',
  graph.join(';'),
  '-map',
  '[v]',
  '-frames:v',
  String(frames),
  '-an',
  '-c:v',
  'libx264',
  '-threads',
  '3',
  '-crf',
  '12',
  '-preset',
  'fast',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-movflags',
  '+faststart',
  file,
])
const {
  streams: [v],
} = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]))
if (Number(v.nb_frames) !== frames || v.avg_frame_rate !== '24/1' || Number(v.duration) !== frames / 24)
  throw Error(file)
execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-threads', '2', '-i', file, '-f', 'null', '-'])
