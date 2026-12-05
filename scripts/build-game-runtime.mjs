import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'
import standalone from 'ajv/dist/standalone/index.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const behaviorDirectory = join(root, 'src/lib/game/behavior/wasm')
const [behaviorBytes, behaviorSource, behaviorBuild] = await Promise.all([
  readFile(join(root, 'public/game/chorono-behavior.wasm')),
  readFile(join(behaviorDirectory, 'behavior_vm.cpp')),
  readFile(join(behaviorDirectory, 'behaviorWasmBuild.json'), 'utf8').then(JSON.parse),
])
const behaviorIntegrity = `sha256-${createHash('sha256').update(behaviorBytes).digest('base64')}`
if (behaviorIntegrity !== behaviorBuild.integrity || createHash('sha256').update(behaviorSource).digest('hex') !== behaviorBuild.sourceSha256
  || !WebAssembly.validate(behaviorBytes)) {
  throw new Error('Game behavior WASM and source must match the pinned build. Run npm run build:game:behavior.')
}
const directory = await mkdtemp(join(tmpdir(), 'chorono-game-schemas-'))
try {
  const schemaModule = join(directory, 'schemas.cjs')
  await build({
    absWorkingDir: root,
    stdin: { resolveDir: root, contents: `
      import { PARTICLE_NODE_KINDS, particleGraphTopologySchema } from './src/lib/particles/graph'
      import { particleSimulationSourceSchema } from './src/lib/particles/simulation/ParticleProgramCompiler'
      import { particleParameterSchema } from './src/lib/particles/simulation/ParticleParameterSchema'
      export const schemas = [particleGraphTopologySchema, particleSimulationSourceSchema, ...PARTICLE_NODE_KINDS.map(particleParameterSchema)]
    ` },
    bundle: true, platform: 'node', format: 'cjs', outfile: schemaModule,
  })
  const { schemas } = createRequire(import.meta.url)(schemaModule)
  const ajv = new Ajv({ strict: false, code: { source: true } })
  const exports = {}, lookup = []
  for (const [index, schema] of schemas.entries()) {
    const name = `schema${index}`
    ajv.addSchema(schema, name)
    exports[name] = name
    lookup.push(`[${JSON.stringify(JSON.stringify(schema))}, exports.${name}]`)
  }
  // Existing render imports reach these schema owners at startup. Use Ajv's
  // standalone output for the same validators so the player can keep its CSP.
  const compiled = standalone(ajv, exports) + `
    const validators = new Map([${lookup.join(',')}]);
    module.exports = class GameSchemaValidators {
      constructor(options) {
        if (options?.strict !== false || options?.allErrors)
          throw new Error('This validation configuration is unavailable in the Game player.');
      }
      compile(schema) {
        const validate = validators.get(JSON.stringify(schema));
        if (!validate) throw new Error('This source schema is unavailable in the Game player.');
        return validate;
      }
    };
  `
  await build({
    absWorkingDir: root,
    entryPoints: ['src/lib/game/export/browserPlayer.ts'],
    outfile: 'public/game/chorono-game.generated.js',
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2020',
    minify: true,
    plugins: [{
      name: 'strict-game-schema-validation',
      setup(plugin) {
        plugin.onResolve({ filter: /^ajv$/ }, () => ({ path: 'game-validators', namespace: 'chorono-game' }))
        plugin.onLoad({ filter: /^game-validators$/, namespace: 'chorono-game' }, () => ({ contents: compiled, resolveDir: root }))
      },
    }],
  })
} finally {
  await rm(directory, { recursive: true, force: true })
}
