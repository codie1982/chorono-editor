import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = resolve(process.argv[2] ?? join(root, 'public/game/chorono-behavior.wasm'))
const source = join(root, 'src/lib/game/behavior/wasm/behavior_vm.cpp')
const buildMetadata = join(dirname(source), 'behaviorWasmBuild.json')
const emscriptenVersion = '4.0.23'
const wasmAbiVersion = 2

/** Read command output for a toolchain identity check without invoking a shell. */
function query(executable, args) {
  return execFileSync(executable, args, { encoding: 'utf8' }).trim()
}

/** Select the pinned SDK or explicitly provided local verification compiler
 * and linker. The kernel links without libc or an SDK runtime. */
function toolchain() {
  const cxx = process.env.CHORONO_GAME_BEHAVIOR_CXX
  const linker = process.env.CHORONO_GAME_BEHAVIOR_WASM_LD
  if (cxx || linker) {
    if (!cxx || !linker) throw new Error('Set both CHORONO_GAME_BEHAVIOR_CXX and CHORONO_GAME_BEHAVIOR_WASM_LD.')
    const compilerVersion = query(cxx, ['--version']).split('\n')[0]
    const linkerVersion = query(linker, ['--version']).split('\n')[0]
    if (!/\bclang version 19\.1\.7\b/.test(compilerVersion) || !/^LLD 18\.1\.7\b/.test(linkerVersion)) {
      throw new Error(`Expected local Clang 19.1.7 and LLD 18.1.7. Found ${compilerVersion} and ${linkerVersion}.`)
    }
    return { cxx, linker, label: `${compilerVersion} / ${linkerVersion}` }
  }
  const version = query('em++', ['--version']).split('\n')[0]
  if (!version.includes(` ${emscriptenVersion} `) && !version.endsWith(` ${emscriptenVersion}`)) {
    throw new Error(`Expected Emscripten ${emscriptenVersion}. Found ${version}.`)
  }
  const bin = query('em-config', ['LLVM_ROOT'])
  return { cxx: join(bin, 'clang++'), linker: join(bin, 'wasm-ld'), label: `Emscripten ${emscriptenVersion}` }
}

const { cxx, linker, label } = toolchain()
await mkdir(dirname(output), { recursive: true })
const directory = await mkdtemp(join(dirname(output), '.chorono-behavior-'))
try {
  const object = join(directory, 'behavior.o')
  const candidate = join(directory, 'behavior.wasm')
  execFileSync(cxx, ['--target=wasm32-unknown-unknown', '-std=c++20', '-Oz', '-ffreestanding', '-fno-exceptions',
    '-fno-rtti', '-Wall', '-Wextra', '-Werror', '-c', source, '-o', object], { stdio: 'inherit' })
  execFileSync(linker, ['--no-entry', '--export-memory', '--initial-memory=65536', '--max-memory=65536', '--strip-all',
    '-z', 'stack-size=4096', object, '-o', candidate], { stdio: 'inherit' })
  const bytes = await readFile(candidate)
  const module = new WebAssembly.Module(bytes)
  const imports = WebAssembly.Module.imports(module)
  if (imports.length !== 1 || imports[0].module !== 'chorono' || imports[0].name !== 'visit' || imports[0].kind !== 'function') {
    throw new Error('The compiled Game behavior WASM module requests unsupported host imports.')
  }
  const check = new WebAssembly.Instance(module, { chorono: { visit: () => 0 } }).exports
  if (check.abi() !== wasmAbiVersion || check.memory.buffer.byteLength !== 65536) throw new Error('Unexpected Game behavior WASM ABI.')
  const metadataCandidate = join(directory, 'behaviorWasmBuild.json')
  if (!process.argv[2]) {
    const hash = createHash('sha256').update(bytes).digest('base64')
    const sourceSha256 = createHash('sha256').update(await readFile(source)).digest('hex')
    await writeFile(metadataCandidate, JSON.stringify({ integrity: `sha256-${hash}`, toolchain: label, sourceSha256 }, null, 2) + '\n')
  }
  // Preserve the previous valid output if compilation, linking or validation fails.
  await rename(candidate, output)
  if (!process.argv[2]) await rename(metadataCandidate, buildMetadata)
  console.log(`Built ${output} (${bytes.length} bytes, ${label}).`)
} finally {
  await rm(directory, { recursive: true, force: true })
}
