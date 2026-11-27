import { copyFile, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'tsup'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, 'dist/render3d')
const readJson = async name => JSON.parse(await readFile(path.join(root, name), 'utf8'))
const [compatibility, lock] = await Promise.all([readJson('compatibility/playback.json'), readJson('package-lock.json')])

await build({
  config: false,
  entry: { render3d: path.join(root, 'src/lib/model3d/render/clustered/index.ts') },
  tsconfig: path.join(root, 'tsconfig.json'),
  outDir: path.join(output, 'dist'),
  format: ['esm'],
  outExtension: () => ({ js: '.mjs' }),
  platform: 'browser',
  target: 'es2020',
  external: [/^three(?:\/|$)/],
  dts: { compilerOptions: { incremental: false } },
  splitting: false,
  clean: true,
})

// The standalone installer carries only the shared 3D entry. Three stays a peer
// so desktop scenes and the rendering entry share the host's pinned version.
const manifest = {
  name: '@chorono/runtime',
  version: compatibility.targets.runtime.current,
  license: 'MIT',
  exports: { './render3d': { types: './dist/render3d.d.mts', import: './dist/render3d.mjs' } },
  files: ['dist'],
  peerDependencies: { three: lock.packages['node_modules/three'].version },
  sideEffects: false,
}
await Promise.all([
  writeFile(path.join(output, 'package.json'), JSON.stringify(manifest, null, 2) + '\n'),
  copyFile(path.join(root, 'LICENSE'), path.join(output, 'LICENSE')),
])
