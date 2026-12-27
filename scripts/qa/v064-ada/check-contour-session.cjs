const { app } = require('electron'),
  { readFileSync, writeFileSync, mkdtempSync } = require('node:fs'),
  { join, resolve } = require('node:path')
// Run in the repository's development Electron shell against a built
// Desktop runtime. The GLB helpers are bundled into the private QA folder.
const args = process.argv.slice(
  process.argv.findIndex((arg) => arg.endsWith('check-contour-session.cjs')) + 1,
)
if (args.length !== 3) throw Error('Expected runtime, poses and a new scratch directory')
const [runtime, posesDir, root] = args.map((s) => resolve(s))
const assert = require('node:assert/strict')
const { CaptureSession } = require(resolve('packages/desktop/render/capture.cjs'))
const { renderFrame } = require(resolve('packages/desktop/render/frameRenderer.cjs'))

const vendor = require(join(runtime, 'renderVendor.cjs'))
app.on('window-all-closed', () => {})
/** Verify motion on actual frozen GLBs through the Desktop workspace and
 * sandboxed WebGL renderer. Only these temporary fixtures get a uniform
 * high-contrast ink style. Compare a cut to its warm version, then replay
 * the first three poses exactly. The original poses stay read-only. */
app
  .whenReady()
  .then(async () => {
    require('node:fs').mkdirSync(root)
    const helpers = join(root, 'glb.cjs')
    const donor = resolve('../chorono-render')
    require(join(donor, 'node_modules/esbuild')).buildSync({
      entryPoints: [join(donor, 'companion/scene-gltf.ts')],
      bundle: true,
      platform: 'node',
      external: ['jsonc-parser'],
      outfile: helpers,
    })
    require('node:fs').symlinkSync(join(donor, 'node_modules'), join(root, 'node_modules'), 'junction')
    const { openGlb, packGlb } = require(helpers)
    const settings = {
      device: 'gpu',
      shader: 'toon',
      renderer: 'gpu-webgl2',
      toonProfile: 'linear',
      samples: 32,
      threads: 0,
      format: 'png',
      width: 448,
      height: 252,
      antiAliasing: 'standard',
      pbrProfile: 'balanced',
      pbrExposure: -0.35,
      pbrAmbient: 0.5,
      pbrDirectional: 0.9,
      pbrEnvironment: 0.3,
    }
    const capture = new CaptureSession()
    const output = mkdtempSync(join(root, 'job-'))
    console.log(output)
    const poses = [32, 33, 34, 33, 34, 32, 33, 34],
      digests = []
    const run = capture.capture.bind(capture)
    capture.capture = async (rt, input, ...args) => {
      const result = await run(rt, input, ...args)
      assert.equal(result.backend.hardware, true)
      assert.equal(Object.keys(input.inkStep.frozen).length, 9)
      console.log('owners', Object.keys(input.inkStep.frozen).length, 'device', result.backend.renderer)
      return result
    }
    try {
      for (let index = 0; index < poses.length; index++) {
        const temporary = mkdtempSync(join(output, 'pose-')),
          source = join(temporary, 'pose.glb')
        const { doc, binary } = openGlb(
          require('node:zlib').gunzipSync(readFileSync(join(posesDir, poses[index] + '.glb.gz'))),
        )
        for (const m of doc.materials) {
          m.extras = {
            ...m.extras,
            choronoToon: {
              family: 'celToon',
              shadow: '#8c7380',
              light: '#fff6ec',
              bands: 2,
              threshold: 0.38,
              softness: 0.01,
              specular: 0,
              rim: 0,
              ink: '#450c09',
              outline: 1.2,
              edges: {
                version: 1,
                depth: true,
                normal: true,
                silhouette: true,
                depthPercent: 5,
                normalDegrees: 65,
              },
            },
          }
        }
        writeFileSync(source, packGlb(doc, binary))
        const result = await renderFrame({
          vendor,
          runtime,
          source,
          temporary,
          output,
          index,
          settings,
          capture,
          inkCut: [0, 3, 5].includes(index),
          fps: 24,
          signal: AbortSignal.timeout(70000),
        })
        digests.push(result.png.sha256)
        console.log(index, result.png.sha256)
      }
    } finally {
      capture.dispose()
    }
    if (digests[1] === digests[3] || [0, 1, 2].some((i) => digests[i] !== digests[i + 5]))
      throw Error('History did not change coverage or did not reset.')
    console.log('ordered sequence and repeated shot passed')
    app.quit()
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
