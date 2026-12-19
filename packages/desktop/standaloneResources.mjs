import { cp, copyFile, mkdir, readFile, readdir, realpath, rm, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'

/** Exclude private local files and the build-time Electron dependency from
 * the renderer bundle. Electron Builder owns the signed application shell. */
export function isStandaloneResource(path) {
  const parts = path.split(/[\\/]/)
  if (parts[0] === 'projects') return false
  return !parts.some((part, index) =>
    part === '.chorono' || part === '.mcp.json' || part === '.bin' || part === '.env' || part.startsWith('.env.')
    || (part === 'electron' && parts[index - 1] === 'node_modules'))
}

/** Prepare an owned, self-contained npm runtime from Next's standalone tree
 * and file traces. Worktrees may borrow node_modules outside the tracing root;
 * copy only their traced files into the package's local node_modules. Never
 * mutate shared dependencies or embed absolute symlinks. Invalid trace paths,
 * missing modules and >512MiB copied dependencies fail before packaging. */
export async function prepareStandaloneResources(root) {
  const standalone = join(root, '.next/standalone'), output = join(root, 'build/desktop-server')
  await rm(output, { recursive: true, force: true }); await mkdir(output, { recursive: true })
  await cp(standalone, output, { recursive: true, dereference: true, filter: path => isStandaloneResource(relative(standalone, path)) })
  const traces = [join(root, '.next/next-server.js.nft.json')]
  const scan = async directory => {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, item.name)
      if (item.isDirectory()) await scan(path)
      else if (item.name.endsWith('.nft.json')) traces.push(path)
    }
  }
  await scan(join(root, '.next/server'))
  const files = new Map()
  // Next's generated bootstrap and Webpack App Route externals can be absent
  // from the emitted traces. Resolve these entry points before detaching.
  const bootstrap = createRequire(join(root, 'package.json'))
  const nextDescriptor = bootstrap.resolve('next/package.json')
  const runtimeModules = ['next', 'next/dist/compiled/next-server/app-route.runtime.prod.js']
  const runtimeEntries = runtimeModules.map(entry => bootstrap.resolve(entry))
  const { nodeFileTrace } = createRequire(import.meta.url)('next/dist/compiled/@vercel/nft')
  const base = dirname(dirname(dirname(nextDescriptor)))
  const runtimeTrace = await nodeFileTrace(runtimeEntries, { base, processCwd: root })
  const add = async source => {
    const marker = `${sep}node_modules${sep}`, index = source.indexOf(marker)
    if (index < 0) return
    const name = source.slice(index + marker.length)
    if (!isStandaloneResource(join('node_modules', name))) return
    const destination = resolve(output, 'node_modules', name)
    if (!destination.startsWith(`${output}${sep}node_modules${sep}`)) throw new Error('Standalone dependency escapes the package.')
    const previous = files.get(destination)
    if (previous && previous !== source && await realpath(previous) !== await realpath(source)) throw new Error(`Conflicting standalone dependency: ${name}`)
    files.set(destination, source)
  }
  await add(nextDescriptor)
  for (const source of runtimeEntries) await add(source)
  for (const file of runtimeTrace.fileList) await add(resolve(base, file))
  for (const trace of traces) {
    const { files: entries } = JSON.parse(await readFile(trace, 'utf8'))
    if (!Array.isArray(entries) || entries.some(path => typeof path !== 'string')) throw new Error('Invalid standalone dependency trace.')
    for (const entry of entries) await add(resolve(dirname(trace), entry))
  }
  // Files can be traced while their package descriptor is omitted. Preserve
  // Node package entry/exports/type semantics for every containing npm owner.
  const descriptors = new Set()
  for (const source of files.values()) {
    const parts = source.split(sep)
    parts.forEach((part, i) => {
      if (part === 'node_modules' && parts[i+1]) descriptors.add([...parts.slice(0, i+(parts[i+1].startsWith('@') ? 3 : 2)), 'package.json'].join(sep))
    })
  }
  for (const source of descriptors) {
    try { await stat(source) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    const marker = `${sep}node_modules${sep}`, name = source.slice(source.indexOf(marker)+marker.length)
    files.set(resolve(output, 'node_modules', name), source)
  }
  let bytes = 0
  for (const [destination, source] of files) {
    const info = await stat(source)
    if (!info.isFile() || (bytes += info.size) > 512 * 1024 ** 2) throw new Error('Standalone dependency size/type exceeds the package profile.')
    await mkdir(dirname(destination), { recursive: true }); await copyFile(source, destination)
  }
  const require = createRequire(join(output, 'server.js'))
  const ownedModules = `${await realpath(join(output, 'node_modules'))}${sep}`
  for (const entry of runtimeModules) {
    if (!(await realpath(require.resolve(entry))).startsWith(ownedModules)) throw new Error(`Standalone Next resolution still depends on the checkout: ${entry}`)
  }
  return output
}
