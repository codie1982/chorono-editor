import { build } from 'esbuild'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'

/** Shared standalone QA preparation. Inputs/digests are captured once here for
 * audio and source-lifetime checks; this adds no application route/injection.
 * A sourceRoot permits immutable complete-tree comparisons, never a running
 * Next cache. Browser builds have no process shim: explicit public build inputs
 * default to local/no diagnostics and may be overridden by a focused fixture. */
export async function prepareNativeCheck({ entry, output, name, title, metadata = {}, plugins = [], defines = {}, format = 'iife', development = false, sourceRoot = process.cwd() }) {
  await mkdir(output, { recursive: true })
  const result = await build({ absWorkingDir: sourceRoot, entryPoints: [entry], bundle: true, platform: 'browser', target: 'es2022',
    external: ['/desktop/*'], minify: true, jsx: 'automatic', tsconfig: path.join(sourceRoot, 'tsconfig.json'), metafile: true, plugins, format,
    define: { 'process.env': '{}', 'process.env.NODE_ENV': JSON.stringify(development ? 'development' : 'production'),
      ...Object.fromEntries(['CHORONO_OFFICIAL_BUILD_ID','CHORONO_OFFICIAL_BUILD_CHANNEL','CHORONO_DIAGNOSTICS_ENDPOINT','CHORONO_DIAGNOSTICS_OPERATOR','CHORONO_DESKTOP_VERSION'].map(key=>['process.env.NEXT_PUBLIC_'+key,'undefined'])),
      'process.env.NEXT_PUBLIC_CHORONO_ANALYTICS_ENABLED': JSON.stringify('0'),
      ...defines }, outfile: path.join(output, `${name}.js`) })
  const digest = bytes => createHash('sha256').update(bytes).digest('hex'), sources = []
  for (const file of Object.keys(result.metafile.inputs).filter(name => !name.startsWith('(disabled):') && !name.startsWith('<define:')).sort()) sources.push({ path: file, sha256: digest(await readFile(path.resolve(sourceRoot, file))) })
  const css = await readFile(path.join(output, `${name}.css`)).catch(error => { if (error.code === 'ENOENT') return null; throw error })
  await writeFile(path.join(output, `${name}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${css ? `<link rel="stylesheet" href="${name}.css">` : ''}</head><body><div id="app"></div><script${format === 'esm' ? ' type="module"' : ''} src="${name}.js"></script></body></html>`)
  return { preparedAt: new Date().toISOString(), ...metadata, reactMode: development ? 'development' : 'production', sources,
    bundleSha256: digest(await readFile(path.join(output, `${name}.js`))), cssSha256: css ? digest(css) : null }
}

/** Actual EditorPage QA needs the local welcome font and editor Tailwind rules.
 * Share this preparation across responsive and selection acceptance. Only QA
 * artifacts are written; caller must stop Next before compiling the fixture. */
export async function prepareFullEditorCheck({
  entry, output, name, title, rigidPreview = false, fracturePreview = false, ropePreview = false, clothPreview = false, fluidPreview = false, gasPreview = false,
}) {
  // Next resolves new URL(worker.ts, import.meta.url) itself. A standalone
  // esbuild fixture needs the same production worker at a flat static URL.
  // Only its packaging URL changes; source/worker logic and digests are retained.
  const worker = await prepareNativeCheck({ entry: 'src/lib/geometry/boolean/boolean.worker.ts', output, name: 'boolean-worker', title: 'Boolean worker', format: 'esm' })
  const bandWorker = await prepareNativeCheck({ entry: 'src/lib/spline/band/band.worker.ts', output, name: 'band-worker', title: 'Band worker', format: 'esm' })
  const outlineWorker = await prepareNativeCheck({ entry: 'src/lib/spline/outline/outline.worker.ts', output, name: 'outline-worker', title: 'Outline worker', format: 'esm' })
  const chamferWorker = await prepareNativeCheck({ entry: 'src/lib/spline/chamfer/chamfer.worker.ts', output, name: 'chamfer-worker', title: 'Chamfer worker', format: 'esm' })
  const filletWorker = await prepareNativeCheck({ entry: 'src/lib/spline/fillet/fillet.worker.ts', output, name: 'fillet-worker', title: 'Fillet worker', format: 'esm' })
  const imageWorker = await prepareNativeCheck({ entry: 'src/lib/asset/imageDocument/f1/imageFloat.worker.ts', output, name: 'image-float-worker', title: 'Texture CPU worker', format: 'esm' })
  const rigidWorker = rigidPreview ? await prepareNativeCheck({ entry: 'src/lib/bake/workers/rigidBodySimulation.worker.ts',
    output, name: 'rigid-worker', title: 'Rigid preview worker', format: 'esm' }) : undefined
  const fractureWorker = fracturePreview ? await prepareNativeCheck({ entry: 'src/lib/fracture/fractureGeometry.worker.ts',
    output, name: 'fracture-geometry-worker', title: 'Destruction geometry worker', format: 'esm' }) : undefined
  const ropeWorker = ropePreview ? await prepareNativeCheck({ entry: 'src/lib/simulation/rope/ropeSimulation.worker.ts',
    output, name: 'rope-worker', title: 'Rope simulation worker', format: 'esm' }) : undefined
  const clothWorker = clothPreview ? await prepareNativeCheck({ entry: 'src/lib/simulation/cloth/clothSimulation.worker.ts',
    output, name: 'cloth-worker', title: 'Cloth simulation worker', format: 'esm' }) : undefined
  const fluidWorker = fluidPreview ? await prepareNativeCheck({ entry: 'src/lib/simulation/fluid/fluidSimulation.worker.ts',
    output, name: 'fluid-worker', title: 'Liquid simulation worker', format: 'esm' }) : undefined
  const gasWorker = gasPreview ? await prepareNativeCheck({ entry: 'src/lib/simulation/gas/gasSimulation.worker.ts',
    output, name: 'gas-worker', title: 'Smoke simulation worker', format: 'esm' }) : undefined
  const metadata = await prepareNativeCheck({ entry, output, name, title, format: 'esm',
    metadata: { worker, bandWorker, outlineWorker, chamferWorker, filletWorker, imageWorker,
      ...(rigidWorker ? { rigidWorker } : {}), ...(fractureWorker ? { fractureWorker } : {}),
      ...(ropeWorker ? { ropeWorker } : {}), ...(clothWorker ? { clothWorker } : {}),
      ...(fluidWorker ? { fluidWorker } : {}), ...(gasWorker ? { gasWorker } : {}) },
    plugins: [{ name: 'local-welcome-font', setup(api) {
      api.onResolve({ filter: /^\/fonts\/GeistVF\.woff$/ }, () => ({ path: './GeistVF.woff', external: true }))
    } }, { name: 'boolean-worker-fixture-url', setup(api) {
      if (rigidWorker) api.onLoad({ filter: /RigidBodyWorkerClient\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('../workers/rigidBodySimulation.worker.ts', import.meta.url)", "new URL('./rigid-worker.js', import.meta.url)",
        ),
      }))
      if (fractureWorker) api.onLoad({ filter: /FractureGeometryWorkerClient\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('./fractureGeometry.worker.ts', import.meta.url)", "new URL('./fracture-geometry-worker.js', import.meta.url)",
        ),
      }))
      if (ropeWorker) api.onLoad({ filter: /RopeSimulationExecutor\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('./ropeSimulation.worker.ts', import.meta.url)", "new URL('./rope-worker.js', import.meta.url)",
        ),
      }))
      if (clothWorker) api.onLoad({ filter: /ClothSimulationExecutor\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('./clothSimulation.worker.ts', import.meta.url)", "new URL('./cloth-worker.js', import.meta.url)",
        ),
      }))
      if (fluidWorker) api.onLoad({ filter: /PhysicsFluidBake\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('./fluidSimulation.worker.ts', import.meta.url)", "new URL('./fluid-worker.js', import.meta.url)",
        ),
      }))
      if (gasWorker) api.onLoad({ filter: /PhysicsGasBake\.ts$/ }, async args => ({
        loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace(
          "new URL('./gasSimulation.worker.ts', import.meta.url)", "new URL('./gas-worker.js', import.meta.url)",
        ),
      }))
      api.onLoad({ filter: /(SplineBandWorkerClient|BooleanWorkerClient|OutlineWorkerClient|ChamferWorkerClient|FilletWorkerClient|FloatImagePresentation)\.ts$/ }, async args => ({ loader: 'ts',
        contents: (await readFile(args.path, 'utf8')).replace("new URL('./boolean.worker.ts', import.meta.url)", "new URL('./boolean-worker.js', import.meta.url)")
          .replace("new URL('./band.worker.ts', import.meta.url)", "new URL('./band-worker.js', import.meta.url)")
          .replace("new URL('./outline.worker.ts', import.meta.url)", "new URL('./outline-worker.js', import.meta.url)")
          .replace("new URL('./chamfer.worker.ts', import.meta.url)", "new URL('./chamfer-worker.js', import.meta.url)")
          .replace("new URL('./fillet.worker.ts', import.meta.url)", "new URL('./fillet-worker.js', import.meta.url)")
          .replace("new URL('./imageFloat.worker.ts', import.meta.url)", "new URL('./image-float-worker.js', import.meta.url)") }))
    } }] })
  await mkdir(path.join(output, 'desktop'), { recursive: true })
  await copyFile('public/desktop/home-release-orbit.jpg', path.join(output, 'desktop/home-release-orbit.jpg'))
  await copyFile('public/fonts/GeistVF.woff', path.join(output, 'GeistVF.woff'))
  execFileSync('node_modules/.bin/tailwindcss', ['-i', 'src/app/globals.css', '-o', path.join(output, 'editor-base.css'), '--minify'], { stdio: 'pipe' })
  const html = path.join(output, `${name}.html`)
  await writeFile(html, (await readFile(html, 'utf8')).replace('</head>', '<link rel="stylesheet" href="editor-base.css"></head>'))
  await writeFile(path.join(output, `${name}-sources.json`), JSON.stringify(metadata, null, 2))
  return { output, html, sources: metadata.sources.length }
}
