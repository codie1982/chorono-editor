import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

/** Bundle only verified native frames. The two PNG sheets are screenshots
 * of the full pair and the same fixed CSS windows for both engines. */
const root = resolve(process.argv[2])
const score = JSON.parse(await readFile(join(root, 'firefly.json'), 'utf8'))
const frames = {}
for (const key of ['large', ...Object.keys(score[384].samples)]) {
  frames[key] = await Promise.all(['Before', 'After'].map(async side => {
    const dir = key === 'large' ? join(root, 'Large', side) : join(root, side, key)
    const bytes = await readFile(join(dir, 'filtered.png'))
    return 'data:image/png;base64,' + bytes.toString('base64')
  }))
}
const template = await readFile(new URL('./firefly-view.html', import.meta.url), 'utf8')
const file = join(root, 'index.html')
const data = JSON.stringify({ score, frames }).replaceAll('<', '\\u003c')
await writeFile(file, template.replace('/*RESULTS*/', () => data))
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1140 }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(pathToFileURL(file).href)
  /** Wait for the current selection to decode before inspecting layout or taking screenshots. */
  const check = async size => {
    const result = await page.evaluate(async () => {
      const images = [...document.images]
      await Promise.all(images.map(img => img.decode()))
      return { widths: images.map(img => img.naturalWidth), fits: document.body.scrollWidth <= innerWidth }
    })
    assert.deepEqual(result, { widths: Array(8).fill(size), fits: true })
  }
  await check(768)
  assert.equal((await page.locator('#pair img').first().boundingBox()).width, 768)
  for (const [id, name] of [['pair', 'portraits'], ['detail', 'detail']]) {
    await page.locator('#' + id).screenshot({ path: join(root, name + '.png') })
  }
  for (const key of Object.keys(frames)) {
    await page.selectOption('#seed', key)
    await check(key === 'large' ? 768 : 384)
    const size = key === 'large' ? 768 : 384
    const trial = score[size].samples[key === 'large' ? 1006 : key]
    for (const [index, side] of ['Before', 'After'].entries()) {
      assert.equal(await page.locator('tbody tr').last().locator('td').nth(index + 1).innerText(),
        String(trial[side].final.head.counts[25]))
    }
  }
  await page.check('#wipe')
  await page.locator('#handle').press('End')
  assert.equal(await page.locator('#split').evaluate(n => n.style.getPropertyValue('--cut')), '100%')
  await page.locator('#handle').press('Home')
  assert.equal(await page.locator('#split').evaluate(n => n.style.getPropertyValue('--cut')), '0%')
  await page.setViewportSize({ width: 390, height: 844 })
  await check(768)
  await page.uncheck('#wipe')
  await check(768)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
