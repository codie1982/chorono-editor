/** Standalone WebGL2 QA driver. Bundle an instrumented *copy* of the two
 * CLI entries. Both arms use identical source assets, camera and animation.
 * Only the earlier geometry-outline.ts is read from Git for Before. */
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs'),
  p = require('node:path')
const [directory, root, group] = process.argv.slice(2)
if (!directory || !root || !['Before', 'After'].includes(group))
  throw Error('Expected Cizgi directory, QA directory and Before or After')
const D = p.resolve(directory),
  B = p.resolve(root),
  R = p.resolve('../chorono-render')
const { build } = require(p.join(R, 'node_modules/esbuild'))
const baseline = 'cd045e03ba5c25e3d67274917c4b1a7683383fe0'
const frames = Array.from({ length: 312 }, (_, i) => i)
const out = p.join(B, group),
  output = p.join(out, 'frames'),
  packageRoot = p.join(out, 'scene')
const read = (path) => fs.readFileSync(path, 'utf8'),
  write = (path, x) => fs.writeFileSync(path, JSON.stringify(x))
/** Accept only the reviewed source, including the two browser shader snippets. */
function fixture(file, hash) {
  const value = read(p.join(D, file))
  if (createHash('sha256').update(value).digest('hex') !== hash)
    throw Error('Unexpected film fixture ' + file)
  return value
}
const scene = JSON.parse(
  fixture('Sahne/scene.json', 'ad79e51ea68b959e72990e22b7bed3467db7286e6730a1e5bf3776d647654a4b'),
)
fs.mkdirSync(out)
fs.mkdirSync(output)
fs.mkdirSync(packageRoot)
fs.symlinkSync(p.join(R, 'node_modules'), p.join(out, 'node_modules'), 'dir')
fs.cpSync(p.join(D, 'Sahne/assets'), p.join(packageRoot, 'assets'), {
  recursive: true,
  mode: fs.constants.COPYFILE_FICLONE,
})
for (const m of scene.materials) {
  if (m.id === 'glass') m.opacity = 0
  if (m.outline.enabled) {
    m.outline.widthPx *= 720 / 1080
    m.toonControls = {
      version: 1,
      keyGain: 1,
      fillGain: 1,
      castShadow: true,
      receiveShadow: true,
      view: 'composite',
      region: null,
      edges: { version: 1, silhouette: true, depth: true, normal: true, depthPercent: 5, normalDegrees: 65 },
    }
  }
}
write(p.join(packageRoot, 'scene.json'), scene)
write(p.join(out, 'request.json'), {
  mode: 'render',
  settings: {
    renderer: 'gpu-webgl2',
    frameCount: frames.length,
    width: 1280,
    height: 720,
    fps: 24,
    startFrame: 0,
    style: 'toon',
    toonProfile: 'toon-linear-v5',
    antiAliasing: 'standard',
  },
  sourceInfo: { id: scene.id, title: 'Ada' },
  output,
  packageRoot,
})
// Keep authored blinks, camera timing and lamp changes. Exclude the old
// custom color shader, dust and depth of field from both renderer captures.
const eye = fixture('Kaynak/Yuz.ts', '944531282c65514d49370e9958247e4ecfd9d152e141723d179cb62d85146158')
const directing =
  fixture('Kaynak/Yonetim.ts', '22e8f3bfc89d6fbf663d4c2cfe3d1063009ca924067f40250975e5c6d5c9cff1')
    .split(' if(!world.userData.motes)')[0]
    .replace(
      '__KAMERA__',
      fixture('Kaynak/Kamera.json', 'aed54083d3daf9b0371736da92e2908284f127616888a63ff94a91d85b95c099'),
    )
    .replace('__PROVA__', JSON.stringify(frames))
    .replace(' cizgiFilm(world,cam)', '') + '\n}'
const plugin = {
  name: 'ada-proof',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, ({ path }) => {
      const file = p.basename(path)
      if (!['gpu-main.ts', 'gpu-renderer.ts', 'viewport.ts', 'geometry-outline.ts'].includes(file)) return
      let s =
        group === 'Before' && file === 'geometry-outline.ts'
          ? execFileSync('git', ['-C', R, 'show', baseline + ':companion/geometry-outline.ts'], {
              encoding: 'utf8',
            })
          : read(path)
      /** Require a unique insertion point. Fail on changed renderer sources. */
      function patch(a, x) {
        if (s.split(a).length !== 2) throw Error(file + ' ' + a)
        s = s.replace(a, () => x)
      }
      if (file === 'viewport.ts') {
        patch(
          '      this.setTime(time);',
          '      const pose=framesToCheck[Math.round(time*24)]/24; this.setTime(pose); yonet(this.world,this.camera as T.PerspectiveCamera,this.renderer,pose);',
        )
        s += '\n' + eye + '\n' + directing
      }
      if (file === 'geometry-outline.ts') {
        patch('    return pixels;', '    ;(window as any).__ink=pixels; return pixels;')
        patch(
          '    for (let y = 0; y < height; y++)',
          '    ;(window as any).__clean=beauty.slice();for (let y = 0; y < height; y++)',
        )
      }
      if (file === 'gpu-renderer.ts')
        patch(
          'await api.writeFrame(index, data);',
          'await api.writeFrame(index, {data,ink:(window as any).__ink,clean:(window as any).__clean});',
        )
      if (file === 'gpu-main.ts') {
        patch('async (event, index, dataURL) => {', 'async (event, index, {data:dataURL,ink,clean}) => {')
        patch(
          '      const file = path.join(output, frameName(index, extension));',
          String.raw`      const file = path.join(output, frameName(index, extension));
      if(!ink||!clean)throw Error("Expected geometry ink")
      const pixels=settings.width*settings.height,alpha=Buffer.alloc(pixels)
      for(let i=0;i<pixels;i++)alpha[i]=ink[4*i+3]
      await writeFile(file+'.ink',alpha)
      const gray=Buffer.alloc(pixels)
      for(let i=0;i<pixels;i++)gray[i]=Math.round(.299*clean[4*i]+.587*clean[4*i+1]+.114*clean[4*i+2])
      await writeFile(file+'.gray',gray)
      await writeFile(file+'.clean',require("node:crypto").createHash("sha256").update(clean).digest("hex"))`,
        )
        patch(
          '    window.webContents.on("render-process-gone"',
          '    window.webContents.on("console-message",(e)=>console.log(e.message)); window.webContents.on("render-process-gone"',
        )
      }
      return { contents: s, loader: 'ts' }
    })
  },
}
/** Assemble isolated Electron files next to the request, then pass the
 * readback through the existing single-use asset and ordered frame IPC. */
async function capture() {
  for (const f of ['gpu-preload.cjs', 'gpu.html']) fs.copyFileSync(p.join(R, 'cli', f), p.join(out, f))
  for (const main of [true, false]) {
    const file = main ? 'gpu-main' : 'gpu-renderer'
    await build({
      absWorkingDir: R,
      entryPoints: ['cli/' + file + '.ts'],
      outfile: p.join(out, file + (main ? '.cjs' : '.js')),
      bundle: true,
      plugins: [plugin],
      ...(main
        ? {
            platform: 'node',
            format: 'cjs',
            target: 'node24',
            external: [
              'electron',
              'ajv',
              'ajv-formats',
              'jsonc-parser',
              'yauzl',
              'fflate',
              'pngjs',
              '@3mfconsortium/lib3mf',
            ],
            define: { 'import.meta.url': '__cliUrl' },
            banner: { js: "const __cliUrl=require('node:url').pathToFileURL(__filename).href;" },
          }
        : { platform: 'browser', format: 'esm', target: 'chrome140' }),
    })
  }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  execFileSync(
    require(p.join(R, 'node_modules/electron')),
    [p.join(out, 'gpu-main.cjs'), '--request-file', p.join(out, 'request.json')],
    { env, stdio: 'inherit' },
  )
  const backend = JSON.parse(read(p.join(output, 'gpu-backend.json')))
  if (!backend.hardware) throw Error('Expected hardware WebGL2')
}
capture().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
