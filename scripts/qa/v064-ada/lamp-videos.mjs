/** Encode registered native C14 renders at 24 fps and a 1/3 speed inspection.
 * The slower file holds every pose. No interpolation or temporal postfilter.
 * Titles sit outside the footage. Compare identical pixels at identical times. */
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const [root, out, work] = process.argv.slice(2)
const plate = join(work, 'lamp-titles.png')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const side = (title, color) => `<section style="--accent:${color}"><header><b>${title}</b>
    <span>Ada · Masa lambası</span></header><footer>Yüz ayrıntısı <span>2× &nbsp; / &nbsp; ⅓ hız</span></footer></section>`
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8"><style>
    body{margin:0;display:flex;background:#121925;color:#ced6e0;font:25px -apple-system,BlinkMacSystemFont,sans-serif}
    section{width:960px;box-shadow:inset 1px 0 #394454}
    header,footer{display:flex;justify-content:space-between;align-items:center;padding:0 35px;height:68px}
    b{color:#fff;border-left:7px solid var(--accent);padding-left:18px;font-size:30px;line-height:1}
    footer{margin-top:540px;height:56px;font-size:23px}footer span{color:var(--accent)}
    </style>${side('Önce · C13', '#ffbb70')}${side('Sonra · C14', '#6fdfcb')}</html>`)
  await page.screenshot({ path: plate })
} finally {
  await browser.close()
}

const reports = []
const input = (name, fps) => [
  '-threads',
  '2',
  '-framerate',
  String(fps),
  '-i',
  join(root, name, 'frames', 'frame_%06d.png'),
]
const run = (args) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args])
const color = 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p[v]'
/** Validate the decoded stream, timing, dimensions and exact frame count. */
function encode(file, args, graph, width, height, fps) {
  const path = join(out, file)
  run([
    ...args,
    '-filter_complex_threads',
    '2',
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    '-an',
    '-c:v',
    'libx264',
    '-threads',
    '3',
    '-crf',
    '13',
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
    path,
  ])
  const {
    streams: [v],
  } = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', path]),
  )
  assert.deepEqual([v.width, v.height, v.avg_frame_rate, +v.nb_read_frames], [width, height, fps + '/1', 152])
  assert.ok(Math.abs(+v.duration - 152 / fps) < 1e-5)
  run(['-xerror', '-i', path, '-f', 'null', '-'])
  reports.push({ file, width, height, frames: 152, fps, seconds: +v.duration })
}
for (const [arm, name] of [
  ['Before', 'Once'],
  ['After', 'Sonra'],
])
  encode('Ada-Lamba-' + name + '.mp4', input(arm, 24), '[0:v]' + color, 1280, 720, 24)

const panels = (i) =>
  `[${i}:v]format=rgb24,split[f${i}][d${i}];[f${i}]scale=960:540:flags=lanczos,format=rgb24[t${i}];` +
  `[d${i}]crop=480:208:x='if(lt(n,84),238,324)':y='if(lt(n,35),238,if(lt(n,84),258,246))',scale=960:416:flags=lanczos,format=rgb24[b${i}];`
const graph =
  panels(0) +
  panels(1) +
  '[t0][t1]hstack[top];[b0][b1]hstack[bottom];' +
  '[2:v]format=rgb24,split[a][b];[a]crop=1920:68:0:0[head];[b]crop=1920:56:0:608[bar];' +
  '[head][top][bar][bottom]vstack=inputs=4:shortest=1,' +
  color
encode(
  'Ada-Lamba-Karsilastirma.mp4',
  [...input('Before', 8), ...input('After', 8), '-loop', '1', '-framerate', '8', '-i', plate],
  graph,
  1920,
  1080,
  8,
)
run([
  '-ss',
  '4',
  '-i',
  join(out, 'Ada-Lamba-Karsilastirma.mp4'),
  '-frames:v',
  '1',
  join(out, 'Ada-Lamba.png'),
])
await writeFile(join(out, 'video.json'), JSON.stringify(reports, null, 2) + '\n')
