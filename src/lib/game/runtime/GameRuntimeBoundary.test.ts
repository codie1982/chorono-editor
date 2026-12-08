import { build, type Metafile } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const repository = fileURLToPath(new URL('../../../../', import.meta.url))
const headlessEntries = [
  'src/lib/game/project.ts',
  'src/lib/game/validation.ts',
  'src/lib/game/runtime/index.ts',
  'src/lib/game/runtime/createGameLevelSession.ts',
  'src/lib/game/setup/gameLaunch.ts',
]
const editorDependencies = /^(src\/(app|components)\/|src\/lib\/editor\/|node_modules\/(react(?:-dom)?|next|electron)\/)/
const headlessHostFolders = [
  'src/lib/asset/', 'src/lib/audio/', 'src/lib/player/',
  'src/lib/game/export/', 'src/lib/game/render/', 'src/lib/game/save/IndexedDb',
]
const sharedData = new Set([
  'src/lib/game/render/gameCamera2D.ts',
  'src/lib/game/render/gameCamera2DSource.ts',
  'src/lib/game/render/gameCamera2DTracking.ts',
  'src/lib/game/render/gameDisplayTransform.ts',
  'packages/desktop/project/game-folders.json',
])
const hostGlobals = [
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB',
  'requestAnimationFrame', 'cancelAnimationFrame', 'HTMLElement', 'HTMLCanvasElement',
  'CanvasRenderingContext2D', 'OffscreenCanvas', 'AudioContext', 'AudioBuffer',
  'WebGLRenderingContext', 'WebGL2RenderingContext', 'GPUDevice', 'GPUTexture',
]
const hostMarker = '__CHORONO_HOST_GLOBAL__'

/** The shared folder manifest is data. Every other native module belongs to its host. */
function isNativeHost(path: string): boolean {
  return path.startsWith('packages/desktop/') && !sharedData.has(path)
}

/** Follow resolved value imports and report the path of any cycle. */
function assertAcyclic(inputs: Metafile['inputs']): void {
  const visited = new Set<string>()
  const stack = new Set<string>()
  const visit = (path: string) => {
    if (stack.has(path)) throw new Error(`Game dependency cycle: ${Array.from(stack).concat(path).join(' → ')}`)
    if (visited.has(path)) return
    stack.add(path)
    for (const dependency of inputs[path].imports) {
      if (dependency.external || !inputs[dependency.path]) throw new Error(`Unresolved Game dependency ${path} → ${dependency.path}`)
      visit(dependency.path)
    }
    stack.delete(path)
    visited.add(path)
  }
  Object.keys(inputs).forEach(visit)
}

it('keeps the Game scene and runtime build graph acyclic and independent of hosts', async () => {
  // esbuild substitutes only unbound references, so a local `window` variable
  // or source comment cannot masquerade as a runtime dependency.
  const define = Object.fromEntries(hostGlobals.flatMap(name =>
    [[name, hostMarker + name], [`globalThis.${name}`, hostMarker + name]]))
  const result = await build({
    absWorkingDir: repository, entryPoints: headlessEntries, outdir: 'boundary-check',
    bundle: true, platform: 'neutral', format: 'esm', write: false, metafile: true, define, treeShaking: false,
  })
  const inputs = result.metafile.inputs
  expect(Object.keys(inputs).filter(path => editorDependencies.test(path) || isNativeHost(path)
    || (!sharedData.has(path) && headlessHostFolders.some(folder => path.startsWith(folder))))).toEqual([])
  for (const output of result.outputFiles) expect(output.text.match(new RegExp(hostMarker + '[A-Za-z]+', 'g')) ?? []).toEqual([])
  assertAcyclic(inputs)
})

it('builds the standalone browser entry without editor or native-host modules', async () => {
  const result = await build({
    absWorkingDir: repository, entryPoints: ['src/lib/game/export/browserPlayer.ts'],
    bundle: true, platform: 'browser', format: 'esm', write: false, metafile: true,
  })
  const inputs = Object.keys(result.metafile.inputs)
  expect(inputs.filter(path => editorDependencies.test(path) || isNativeHost(path))).toEqual([])
})
