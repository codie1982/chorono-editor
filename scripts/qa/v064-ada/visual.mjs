import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { digest } from './rig.mjs'

// Render the verified skinned GLB via the same face solver on a static rest
// body. Do not bake these tests into the character or the original film.
const [, , root, destination] = process.argv
const bytes = await readFile(join(root, 'Ada-Face64.glb'))
const report = JSON.parse(await readFile(join(root, 'rig.json')))
assert.equal(digest(bytes), report.revision)
const result = await build({ entryPoints: ['scripts/qa/v064-ada/view.mjs'],
  format: 'iife', bundle: true, platform: 'browser', write: false })
await mkdir(destination, { recursive: false })
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: result.outputFiles[0].text })
  await page.evaluate(([source, report]) => window.loadRig(source, report), [bytes.toString('base64'), report])
  for (const type of report.geometry ? ['views', 'controls'] : ['poses', 'weights']) {
    const image = await page.evaluate(name => (window.geometry ?? window.board)(name), type)
    await writeFile(join(destination, type + '.png'), Buffer.from(image.split(',')[1], 'base64'), { flag: 'wx' })
    console.log(type)
  }
  if (process.argv.includes('--movie')) {
    const proc = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', '-n', '-f', 'image2pipe', '-framerate', '24',
      '-i', '-', '-c:v', 'libx264', '-threads', '2', '-crf', '15', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', join(destination, 'Ada-Face64.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
    const finished = once(proc, 'exit')
    try {
      for (let i = 0; i < 120; i++) {
        const image = await page.evaluate(index => window.motion(index / 24), i)
        if (!proc.stdin.write(Buffer.from(image.split(',')[1], 'base64'))) await once(proc.stdin, 'drain')
      }
    } finally { proc.stdin.end() }
    assert.equal((await finished)[0], 0)
  }
} finally { await browser.close() }
