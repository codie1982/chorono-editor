/** Two animated Toon key tests, 88 poses at one third speed. The lower
 * strips are absolute pre-ink luma residuals against the 4096² shadow map,
 * not a grade on either beauty image. No interpolation between poses. */
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const [root, out] = process.argv.slice(2)
const plate = join(root, 'shadow-labels.png')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8">
  <style>
  body{margin:0;display:flex;background:#121823;color:#d1d9e5;font:25px -apple-system,sans-serif}
  section{width:960px}header,aside{display:flex;align-items:center;justify-content:space-between;padding:0 30px}
  header{height:80px}aside{height:60px;margin-top:660px;font-size:22px}
  b{font-size:34px;color:#fff;border-left:7px solid var(--c);padding-left:16px}
  strong{font-weight:500;color:var(--c)}
  </style>${['Önce', 'Sonra']
    .map(
      (s, i) => `<section style="--c:${i ? '#66dfc9' : '#ffb760'}">
  <header><b>${s}</b><span>Yönlü ışık testi &nbsp; / &nbsp; ⅓ hız</span></header>
  <aside><span>4096 × 4096 gölge referansından sapma</span><strong>6× görünürlük</strong></aside>
  </section>`,
    )
    .join('')}`)
  await page.screenshot({ path: plate })
} finally {
  await browser.close()
}

const runs = ['key/Before', 'tight/After', 'ref/Before']
const raw = runs.map((_, i) => join(root, 'luma-' + i + '.gray'))
const movie = join(out, 'Ada-Golge-Yakin.mp4')
const inputs = []
const graph = ['[4:v]split[ref0][ref1]']
const encode = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
try {
  for (const run of runs.slice(0, 2))
    inputs.push('-framerate', '8', '-threads', '1', '-i', join(root, run, 'frames/frame_%06d.png'))
  for (const [i, run] of runs.entries()) {
    writeFileSync(raw[i], '')
    for (let n = 0; n < 88; n++) {
      const data = readFileSync(
        join(root, run, 'frames', 'frame_' + String(n).padStart(6, '0') + '.png.gray'),
      )
      if (data.length !== 1280 * 720) throw Error('Wrong diagnostic dimensions')
      appendFileSync(raw[i], data)
    }
    inputs.push(
      '-f',
      'rawvideo',
      '-pixel_format',
      'gray',
      '-video_size',
      '1280x720',
      '-framerate',
      '8',
      '-i',
      raw[i],
    )
  }
  for (const i of [0, 1]) {
    const base = i ? 'lower0' : '5:v'
    graph.push(
      `[${i}:v]crop=480:330:240:216,scale=960:660:flags=lanczos[beauty${i}]`,
      `[${i + 2}:v][ref${i}]blend=all_mode=difference,crop=480:140:240:288,lut=y='min(val*6,255)',scale=960:280:flags=neighbor[diff${i}]`,
      `[${base}][beauty${i}]overlay=${960 * i}:80:format=rgb:shortest=1[top${i}]`,
      `[top${i}][diff${i}]overlay=${960 * i}:800:format=rgb:shortest=1[lower${i}]`,
    )
  }
  graph.push('[lower1]fps=24,scale=out_color_matrix=bt709,format=yuv420p[v]')
  encode([
    ...inputs,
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
    '-threads',
    '3',
    '-c:v',
    'libx264',
    '-crf',
    '12',
    '-preset',
    'fast',
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-movflags',
    '+faststart',
    movie,
  ])
  const [v] = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', movie]),
  ).streams
  if (v.avg_frame_rate !== '24/1' || Number(v.nb_frames) !== 264 || Number(v.duration) !== 11)
    throw Error('Wrong timing')
  encode(['-xerror', '-threads', '2', '-i', movie, '-f', 'null', '-'])
} finally {
  for (const file of raw)
    try {
      unlinkSync(file)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
}
