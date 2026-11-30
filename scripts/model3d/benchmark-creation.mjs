import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
const output = resolve(process.argv[2] ?? 'test-results/creation')
await mkdir(output, { recursive: true })
const bundle = resolve(output, 'benchmark.cjs')
await build({ stdin: { resolveDir: process.cwd(), loader: 'ts', contents: `
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { modelDefaults } from './src/lib/model3d/source/modelDefaults'
import { commitCreation } from './src/lib/model3d/modeling/creation/creationSource'
import { PrimitiveScene } from './src/lib/model3d/modeling/poly/PrimitiveScene'
import { NativeShapeScene } from './src/lib/model3d/modeling/creation/NativeShapeScene'
import { editorResourceBudget } from './src/lib/resources/budget'
const source = modelDefaults('asset'), inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const before = editorResourceBudget.getSnapshot(), report = { samplesPerKind: 125, profile: 'CPU source preparation + actual derived Three buffer configuration; no GPU timing', cases: [] }
const summary = values => { const sorted = [...values].sort((a,b)=>a-b); return { p50: sorted[Math.floor(sorted.length*.5)], p95: sorted[Math.floor(sorted.length*.95)], max: sorted.at(-1) } }
for (const kind of ['box','cylinder','cone','sphere','plane','rectangle','circle','ellipse']) {
  const primitive = new PrimitiveScene(), shape = new NativeShapeScene(), prepare = [], configure = []
  for (let i=0;i<125;i++) {
    const start = performance.now()
    const data = commitCreation(source, inventory, { kind, id: 'benchmark', plane: 'xy', start: {x:0,y:0,z:0}, end: {x:1+i*.0001,y:1,z:0}, height: i%2 ? 1 : -1, secondRadius: .7 })
    const prepared = performance.now(); prepare.push(prepared-start)
    primitive.configure(data.modeling, false, true); shape.configure(data.shapes, true)
    configure.push(performance.now()-prepared)
  }
  primitive.dispose(); shape.dispose()
  report.cases.push({ kind, prepareMs: summary(prepare), configureMs: summary(configure) })
}
const after = editorResourceBudget.getSnapshot()
assert.equal(after.chargedBytes, before.chargedBytes); assert.equal(after.entries,before.entries)
report.cleanup = { chargedBefore: before.chargedBytes, chargedAfter: after.chargedBytes, entriesBefore: before.entries, entriesAfter: after.entries, peakBytes: after.peakBytes }
writeFileSync(process.argv[2], JSON.stringify(report,null,2)); console.log(JSON.stringify(report,null,2))
` }, bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile: bundle, logLevel: 'error', tsconfig: 'tsconfig.json' })
execFileSync(process.execPath, [bundle, resolve(output, 'performance.json')], { stdio: 'inherit' })
