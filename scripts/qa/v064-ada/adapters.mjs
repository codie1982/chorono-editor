import { mkdtemp } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { digest } from './rig.mjs'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** Resolve existing editor readers and authoring contracts from this checkout.
 * The temporary adapter lives under build, outside both asset directories. */
export async function editorAdapters() {
  const outfile = join(await mkdtemp(resolve('build/ada-rig-')), 'adapters.mjs')
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { buildAdaGeometry, bindAdaGeometry, ADA_FACE_BASE } from './src/lib/model3d/face/geometry/adaGeometry'
    export { projectCharacterScene } from './src/lib/model3d/character/characterSource'
    export { readModelDocument } from './src/lib/model3d/source/readModelDocument'
    export { encodeDerived, stream } from './src/lib/model3d/modeling/optimize/binary'
    export { setNativeInfluence } from './src/lib/model3d/modeling/organic/nativeSkinBinding'
    export { scaleSkinInfluences } from './src/lib/animation/skin/skinInfluences'
    export { withModelFace, neutralFaceValues } from './src/lib/model3d/face/modelFaceSource'
    export { applyModelFace } from './src/lib/model3d/face/applyModelFace'
    export { prepareModelSource } from './src/lib/model3d/resources/modelInventory'
    export { contentInstance, assertModelContent } from './src/lib/model3d/content/modelContent'
    export { assertInstanceInventory } from './src/lib/model3d/content/assertInstanceInventory'
  ` }, outfile, platform: 'node', target: 'node22', format: 'esm', bundle: true, packages: 'external' })
  return import(pathToFileURL(outfile).href)
}

/** Headless skeleton/clip decoding only. Actual embedded textures are tested
 * by the desktop renderer. Do not substitute this stub in a visual test. */
export async function decode(bytes, api) {
  const { scene, animations, parser } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return api.prepareModelSource(scene, animations, parser, digest(bytes))
}
