import { mkdir, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))
const desktop = createRequire(new URL('../../../chorono-render/package.json', import.meta.url))
const { chromium } = desktop('playwright')
const bundle = await build({
  absWorkingDir: root,
  stdin: {
    contents: "import { runClusteredBenchmark } from './src/lib/model3d/render/clustered/clusteredBrowserBenchmark'; window.runClusteredBenchmark = runClusteredBenchmark;",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2020',
})
const server = http.createServer((request, response) => {
  if (request.url === '/fixture.js') {
    response.setHeader('content-type', 'text/javascript')
    response.end(bundle.outputFiles[0].contents)
  } else {
    response.end('<!doctype html><script type="module" src="/fixture.js"></script>')
  }
})

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
const errors = []
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] })
  const page = await browser.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', event => {
    if (event.type() === 'error') errors.push(event.text())
  })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => window.runClusteredBenchmark)
  const results = await page.evaluate(() => window.runClusteredBenchmark())
  const report = {
    chrome: browser.version(), host: { platform: os.platform(), cpu: os.cpus()[0]?.model }, ...results, errors,
  }
  const directory = path.join(root, 'test-results/clustered')
  await mkdir(directory, { recursive: true })
  const output = path.join(directory, 'benchmark.json')
  await writeFile(output, JSON.stringify(report, null, 2) + '\n')
  console.log(output)
  console.log(JSON.stringify(report, null, 2))
  if (errors.length || !results.shadow.ownershipIsolated || results.shadow.bluePixels < 50
      || results.shadow.redPixels > 10 || results.shadow.shadowPixels < 12
      || !(results.realtimeFarTriangles < results.imageFarTriangles)) process.exitCode = 1
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
