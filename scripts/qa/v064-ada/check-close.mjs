import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const dir = 'artifacts/QA64-Depth'
const out = process.argv[2]
await mkdir(out, { recursive: true })
const bundle = await build({
  entryPoints: ['scripts/qa/v064-ada/close-study.mjs'],
  platform: 'browser',
  bundle: true,
  write: false,
  format: 'iife',
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
})
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [name, path] of [
    ['Pip', 'Pip/Pip-Board'],
    ['Foot','Foot/Ada-Stone'],
    ['Ada', 'Shots/P69-71/P69-71'],
  ]) {
    const page = await browser.newPage()
    try {
      await page.route('http://localhost/**', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<!doctype html><html></html>' }),
      )
      await page.goto('http://localhost/')
      await page.addScriptTag({ content: bundle.outputFiles[0].text })
      const report = await page.evaluate(
        ([raw, name]) => window.check64(raw, name),
        [await readFile(join(dir, path + '.chorono.json'), 'utf8'), name],
      )
      console.log(name, report)
      await writeFile(join(out, name + '.json'), JSON.stringify(report, null, 2))
      if (name === 'Foot')await writeFile(join(out,'Replant.chorono.json'),await page.evaluate(()=>window.project64))
      if (name === 'Ada') {
        await writeFile(join(out, 'Creek.chorono.json'), await page.evaluate(() => window.project64))
        await page.evaluate(() => window.loadStudy(window.project64, {}).then(() => true))
        try {
          for (const frame of [72, 96, 120])
            await writeFile(
              join(out, frame + '.png'),
              Buffer.from(await page.evaluate((f) => window.studyFrame(f), frame), 'base64'),
            )
        } finally {
          await page.evaluate(() => window.stopStudy())
        }
      }
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
