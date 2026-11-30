import { build } from 'esbuild'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir, cpus, platform, arch, totalmem } from 'node:os'
import { resolve, join } from 'node:path'

const directory = resolve(process.argv[2] ?? 'test-results/modeling')
await mkdir(directory, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), 'chorono-modeling-acceptance-'))
try {
  const output = join(scratch, 'run.cjs'), raw = join(scratch, 'result.json')
  await build({ stdin: { contents: `import {runModelingAcceptance} from './scripts/model3d/modeling-acceptance'; import {writeFileSync} from 'node:fs'; writeFileSync(process.argv[2],JSON.stringify(runModelingAcceptance(process.argv[3])));`, resolveDir: process.cwd(), loader: 'ts' },
    outfile: output, bundle: true, platform: 'node', format: 'cjs', target: 'node20', tsconfig: 'tsconfig.json', logLevel: 'error' })
  execFileSync(process.execPath, ['--expose-gc', output, raw, join(directory, 'modeling.chorono.json')], { stdio: 'inherit' })
  const result = { sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    node: process.version, host: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalMemoryBytes: totalmem() },
    camera: 'No CPU projection; Electron output camera evaluated separately', ...JSON.parse(await readFile(raw, 'utf8')) }
  await writeFile(join(directory, 'benchmark.json'), JSON.stringify(result, null, 2)+'\n')
  console.log(JSON.stringify(result, null, 2))
} finally { await rm(scratch, { recursive: true, force: true }) }
