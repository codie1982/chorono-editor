import { execFile } from 'node:child_process'
import { access, copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'
import { bundleCapture } from './transparentToon.mjs'
import { buildMediaTool } from './buildMediaTool.mjs'
import toolPaths from './toolPaths.cjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const run = promisify(execFile)
import { renderRevision } from './revision.mjs'

/** Bundle pinned Render workers, native executables and the local encoder.
 * Builds consume dependencies compiled on the same OS and CPU as Electron. */
export async function buildIntegratedRender(editorRoot) {
  const { stdout: gitDirectory } = await run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: editorRoot })
  const source = resolve(process.env.CHORONO_RENDER_CHECKOUT ?? join(dirname(gitDirectory.trim()), '..', 'chorono-render'))
  const output = join(editorRoot, 'build', 'integrated-render')
  const { version } = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
  const { stdout: revision } = await run('git', ['rev-parse', 'HEAD'], { cwd: source })
  const { stdout: changes } = await run('git', ['status', '--porcelain'], { cwd: source })
  if (changes.trim() || revision.trim() !== renderRevision) throw new Error(`Use the clean Chorono Render checkout at ${renderRevision}.`)
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true })
  await build({
    entryPoints: [join(here, 'importSequence.mjs')], outfile: join(output, 'importSequence.mjs'),
    alias: { 'chorono-render-sequence': join(source, 'companion/sequence-library.ts') },
    bundle: true, platform: 'node', format: 'esm', mainFields: ['module','main'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  })
  if (process.platform === 'darwin')
    await run('xcrun', ['swiftc', '-module-cache-path', join(editorRoot, 'build/swift-module-cache'), '-O', join(here, 'encodeSequence.swift'), '-o', join(output, 'encodeSequence')])
  await bundle3D(source, output)
  await writeFile(join(output, 'version.txt'), `${version}\n`)
  await writeFile(join(output, 'revision.txt'), revision)
  return output
}

/** Bundle the renderer, bounded source workers and its existing viewport GPU
 * backend. Keep native binaries and the WASM loader outside ASAR. */
async function bundle3D(source, output) {
  const companion = join(source, 'companion')
  const native = join(output, 'native')
  const libraries = join(output, 'lib')
  await Promise.all([mkdir(native, { recursive: true }), mkdir(libraries, { recursive: true })])
  await Promise.all([
    ...['blend-worker', 'scene-import-worker', 'render-prepare-worker'].map(name => buildNode(join(companion, `${name}.ts`), `${name}.cjs`)),
    buildNode(join(here, 'renderVendor.mjs'), 'renderVendor.cjs'),
    bundleCapture(source, output),
    ...['gpu.html', 'gpu-preload.cjs'].map(name => copyFile(join(source, 'cli', name), join(output, name))),
    cp(join(source, 'node_modules/@3mfconsortium/lib3mf'), join(output, 'node_modules/@3mfconsortium/lib3mf'), { recursive: true }),
  ])
  const install = join(source, 'build', 'install')
  const renderer = toolPaths.nativeTool(output, 'chorono-render')
  const installedRenderer = join(install, 'bin', basename(renderer))
  const { stdout } = await run(installedRenderer, ['data-pass-version'])
  if (stdout.trim() !== '1') throw Error('Rebuild and install the pinned CPU renderer for data planes v1.')
  const caps = JSON.parse((await run(installedRenderer, ['transport-capabilities'])).stdout)
  if (caps.version !== 2) throw Error('Rebuild the pinned renderer with CPU transport v2.')
  if (caps.oidn) await cp(join(install,'share','doc','oidn'),join(output,'licenses','oidn'),{ recursive:true })
  await copyFile(installedRenderer, renderer)
  const linked = join(install, process.platform === 'win32' ? 'bin' : 'lib')
  for (const filename of await readdir(linked)) if (/\.dylib$|\.so(?:\.|$)|\.dll$/i.test(filename))
    await cp(join(linked, filename), join(process.platform === 'win32' ? native : libraries, filename), { dereference: true })
  if (process.platform === 'darwin') await makeNativeRelocatable(renderer)
  const assimp = toolPaths.nativeTool(output, 'assimp')
  const assimpSource = process.env.CHORONO_PORTABLE_ASSIMP ?? join(source, 'build/scene-assimp/bin', basename(assimp))
  if (process.platform === 'darwin') await copyTool(assimpSource, assimp)
  else await copyFile(assimpSource, assimp)
  const blender = process.env.CHORONO_BLENDER_APP ?? '/Applications/Blender.app'
  const bundledBlender = join(output, 'converters', process.platform === 'darwin' ? 'Blender.app' : 'Blender')
  await access(join(blender, relative(bundledBlender, toolPaths.blenderTool(output))))
  await mkdir(dirname(bundledBlender), { recursive: true })
  const copyBlender = process.platform === 'darwin' ? run('ditto', [blender, bundledBlender])
    : cp(blender, bundledBlender, { recursive: true, dereference: true })
  await Promise.all([copyBlender, buildMediaTool(output)])

  function buildNode(entry, filename) {
    return build({ entryPoints: [entry], outfile: join(output, filename), bundle: true, platform: 'node', format: 'cjs', target: 'node24',
      mainFields: ['module', 'main'],
      alias: { 'chorono-render-source': source }, external: ['@3mfconsortium/lib3mf'],
      define: { 'import.meta.url': '__renderEntryUrl' }, banner: { js: "const __renderEntryUrl = require('node:url').pathToFileURL(__filename).href;" } })
  }
}

/** Give Embree's installed TBB libraries precedence in the bundled layout. */
async function makeNativeRelocatable(binary) {
  const { stdout } = await run('otool', ['-l', binary])
  if (!stdout.includes('@loader_path/../lib')) await run('install_name_tool', ['-add_rpath', '@loader_path/../lib', binary])
  await run('codesign', ['--force', '--sign', '-', binary])
}

/** Accept a relocatable converter, never an executable tied to a build host. */
async function copyTool(source, target) {
  const { stdout } = await run('otool', ['-L', source])
  const missing = stdout.split('\n').slice(1).some(line => /^\s+\/(?!usr\/lib\/|System\/Library\/)/.test(line))
  if (missing) throw new Error(`${basename(source)} must be a relocatable macOS executable.`)
  await copyFile(source, target)
}
