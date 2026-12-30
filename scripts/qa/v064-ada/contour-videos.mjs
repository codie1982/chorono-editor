import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { digest } from './rig.mjs'

/** Encode all 312 native poses, preserving the authored 13 s AAC stream.
 * Generate titles separately. Every detail uses identical source coordinates
 * in the two captures. Crop changes occur only on the original shot cuts. */
const [root, film, out, comparison] = process.argv.slice(2)
const fast = comparison === '--fast'
const shadow = comparison === '--shadow'
const priorFrames = fast || shadow ? undefined : comparison
const plate = join(root, 'titles.png')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const panel = (name, color) => `<section style="--accent:${color}">
    <header><b>${name}</b><span>${shadow ? 'Ada · Toon gölgeleri' : 'Ada ve Yıldızlı Zarf'}</span></header>
    <aside><strong>Ayrıntı</strong>2×</aside></section>`
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8"><style>
    body{margin:0;background:#121823;font:24px -apple-system,BlinkMacSystemFont,sans-serif;
      color:#c2cbd9;display:flex}section{width:960px;box-shadow:inset 1px 0 #364050}
    header,aside{display:flex;align-items:center;justify-content:space-between;padding:0 34px}
    header{height:72px} b{font-size:34px;color:#fff;letter-spacing:-.5px}
    b:before{display:inline-block;content:"";background:var(--accent);width:6px;height:25px;
      margin-right:14px;border-radius:3px}aside{margin-top:540px;height:52px;
      font-size:23px;color:var(--accent)}strong{font-weight:500;color:#dae2ef}
    </style>${panel('Önce', '#ffb760')}${panel('Sonra', '#66dfc9')}</html>`)
  await page.screenshot({ path: plate })
  // A separate art-direction comparison may use the previous session's
  // cleanly ordered PNGs. Never include it in contour or timing metrics.
  if (priorFrames) {
    await page
      .locator('header b')
      .first()
      .evaluate((el) => (el.textContent = 'Önceki örnek'))
    await page
      .locator('header b')
      .last()
      .evaluate((el) => (el.textContent = 'Toon'))
    await page.screenshot({ path: join(root, 'style.png') })
  }
} finally {
  await browser.close()
}

const report = []
const run = (args) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args])
const input = (name) => [
  '-threads',
  '2',
  '-framerate',
  '24',
  '-i',
  join(root, name, 'frames', 'frame_%06d.png'),
]
const convert = 'scale=out_color_matrix=bt709,format=yuv420p[v]'
const audioHash = (file) =>
  digest(
    execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-c', 'copy', '-f', 'adts', '-']),
  )

/** Reject truncated, mistimed or undecodable deliverables and changed audio. */
async function encode(name, inputs, graph, track) {
  const path = join(out, (shadow ? 'Ada-Golge-' : 'Ada-Kontur-') + name + '.mp4')
  run([
    ...inputs,
    '-i',
    film,
    '-filter_complex_threads',
    '2',
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    '-map',
    track + ':a:0',
    '-c:v',
    'libx264',
    '-threads',
    '3',
    '-preset',
    'fast',
    '-crf',
    '12',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    path,
  ])
  const {
    streams: [v, a],
  } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', path]))
  if (
    v.codec_name !== 'h264' ||
    v.avg_frame_rate !== '24/1' ||
    Number(v.nb_frames) !== 312 ||
    Number(v.duration) !== 13 ||
    Number(a.duration) !== 13 ||
    a.codec_name !== 'aac' ||
    audioHash(path) !== audioHash(film)
  )
    throw Error(path)
  run(['-xerror', '-threads', '2', '-i', path, '-f', 'null', '-'])
  report.push({
    name,
    sha256: digest(await readFile(path)),
    width: v.width,
    height: v.height,
    frames: 312,
    fps: 24,
    seconds: 13,
    audio: a.codec_name,
    audioHash: audioHash(path),
  })
  console.log(name, v.width, v.height, v.nb_frames)
}

for (const [group, name] of [
  ['Before', 'Once'],
  ['After', 'Sonra'],
])
  await encode(name, input(group), '[0:v]' + convert, 1)

const windows = [
  [0, 420, 247],
  [22, 406, 100],
  shadow ? [63, 250, 276] : fast ? [63, 112, 380] : [63, 186, 206],
  [102, 242, 201],
  shadow ? [137, 236, 248] : fast ? [137, 72, 396] : [137, 118, 222],
  [186, 394, 344],
  [219, 528, 151],
  [244, 268, 274],
]
const axis = (k) =>
  windows.slice(1).reduce((expr, w) => `if(gte(n,${w[0]}),${w[k]},${expr})`, String(windows[0][k]))
const graph = []
for (const i of [0, 1]) {
  const under = i ? 'col0' : '2:v'
  graph.push(
    `[${i}:v]split[wide${i}][raw${i}]`,
    `[wide${i}]scale=960:540:flags=lanczos[full${i}]`,
    `[raw${i}]crop=480:208:x='${axis(1)}':y='${axis(2)}',scale=960:416:flags=lanczos[crop${i}]`,
    `[${under}][full${i}]overlay=${i * 960}:72:format=rgb:shortest=1[row${i}]`,
    `[row${i}][crop${i}]overlay=${i * 960}:664:format=rgb:shortest=1[col${i}]`,
  )
}
graph.push('[col1]' + convert)
await encode(
  'Karsilastirma',
  [...input('Before'), ...input('After'), '-loop', '1', '-framerate', '24', '-i', plate],
  graph.join(';'),
  3,
)
if (priorFrames)
  await encode(
    'Toon',
    [
      '-threads',
      '2',
      '-framerate',
      '24',
      '-i',
      join(priorFrames, 'frame_%06d.png'),
      ...input('After'),
      '-loop',
      '1',
      '-framerate',
      '24',
      '-i',
      join(root, 'style.png'),
    ],
    graph.join(';'),
    3,
  )
await writeFile(join(out, 'videos.json'), JSON.stringify(report, null, 2))
