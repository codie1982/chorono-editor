import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'esbuild'

const root = await mkdtemp(resolve('build/qa-v063-e7-'))
console.log('Evidence', root)
const { outputFiles } = await build({ stdin: { contents: `
  export { filmBatch, filmPlugins } from './src/lib/effects/film/filmPass'
  export { defaultEffectFor } from './src/lib/effects/defaultPluginEffect'
`, resolveDir: process.cwd() }, bundle: true, write: false, globalName: 'film' })

// Exercise Chromium premultiplication, real font antialiasing and fractional
// sprite edges. The full-frame oracle changes only the tile dimensions.
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: outputFiles[0].text })
  for (const scale of [1, .5]) {
    const { png, ...report } = await page.evaluate(scale => {
      const { filmBatch, filmPlugins, defaultEffectFor } = window.film
      const canvas = document.createElement('canvas')
      const width = canvas.width = 640 * scale, height = canvas.height = 360 * scale
      const c = canvas.getContext('2d', { willReadFrequently: true })
      c.scale(scale, scale)
      c.fillStyle = '#9e4262'
      c.fillRect(0, 0, 18, 28)
      c.fillStyle = '#e3953a'
      c.fillRect(74, 94, 256, 140)
      c.fillStyle = '#89c6d8'
      c.fillRect(330, 94, 226, 140)
      c.font = 'bold 90px sans-serif'
      c.fillStyle = '#fff'
      c.fillText('Ada', 136, 206)
      const sprite = document.createElement('canvas')
      sprite.width = sprite.height = 140
      const s = sprite.getContext('2d')
      s.fillStyle = 'rgba(122,35,98,.75)'
      s.beginPath()
      s.arc(70, 70, 66.25, 0, Math.PI * 2)
      s.fill()
      c.drawImage(sprite, 448.5, 177.5)
      const add = (type, params) => {
        const row = defaultEffectFor(type)
        Object.assign(row.params, params)
        return filmPlugins.find(p => p.type === type).toBacking(row, { width, height, scaleX: scale, scaleY: scale })
      }
      const outline = add('filmOutline', { widthPx: 2 })
      const effects = [add('filmGrade', { ev: .3, saturation: 1.1 }), add('filmLight', { centerX: .72, sigma: 2.2 }),
        add('filmVignette', { strength: .4 }), add('filmLines', { channel: 'both', opacity: .55, lineWidth: 1.5 }), outline]
      const same = filmBatch(canvas, [add('filmGrade', {}), add('filmLight', { gain: 0 }), add('filmOutline', { opacity: 0 })])
      const start = performance.now()
      const result = filmBatch(canvas, effects, undefined, 101, 57)
      const ms = performance.now() - start
      const ref = filmBatch(canvas, effects, undefined, width, height)
      const pixels = surface => surface.getContext('2d').getImageData(0, 0, width, height).data
      const samples = pixels(result), oracle = pixels(ref)
      const line = pixels(filmBatch(canvas, [outline]))
      let error = 0, ink = 0
      for (let i=0; i<samples.length; i++) error = Math.max(error, Math.abs(samples[i] - oracle[i]))
      for (let x=18*scale; x<40*scale; x++) ink += line[x*4+3]/255
      return { scale, ms, error, ink, identity: same === canvas, corner: line[3], clear: samples.at(-1), png: result.toDataURL().split(',')[1] }
    }, scale)
    console.log(report)
    await writeFile(join(root, 'canvas-' + scale + '.png'), Buffer.from(png, 'base64'))
    assert.equal(report.error, 0)
    assert.equal(report.ink, scale * 2)
    assert.equal(report.corner, 255)
    assert.equal(report.clear, 0)
    assert.ok(report.identity)
  }
} finally {
  await browser.close()
}
