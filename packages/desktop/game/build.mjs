import { createRequire } from 'node:module'
import { copyFile, mkdir, mkdtemp, readdir, realpath, rename, rmdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Arch, build, Platform } from 'electron-builder'

const directory = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const { readGamePackage } = require('./package.cjs')

/** Resolve existing ancestors before creating output so a symlink cannot
 * redirect staging into the source package folder. */
async function canonicalDestination(path) {
  try { return await realpath(path) }
  catch (error) {
    const parent = dirname(path)
    if (error.code !== 'ENOENT' || parent === path) throw error
    return join(await canonicalDestination(parent), basename(path))
  }
}

/** Keep build output outside the manifest's exact input file set. */
function assertSeparateSource(source, output) {
  const path = relative(source, output)
  if (!path || (!isAbsolute(path) && path !== '..' && !path.startsWith('../'))) throw new Error('Choose an output root outside the extracted game package.')
}

/** Wrap one verified web package in pinned Electron. Keep all builder output
 * under a sibling staging directory until the ad-hoc signed app is complete.
 * An existing artifact directory is never overwritten. */
export async function packageGameMacApp(input, output) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Standalone game packaging requires Apple silicon macOS.')
  const source = await realpath(input)
  const packageData = await readGamePackage(source)
  const destination = await canonicalDestination(resolve(output))
  assertSeparateSource(source, destination)
  await mkdir(destination, { recursive: true })
  const outputRoot = await realpath(destination)
  assertSeparateSource(source, outputRoot)
  const stage = await mkdtemp(join(outputRoot, '.chorono-game-'))
  let shell
  try {
    // An app source outside the monorepo has no editor workspace dependencies.
    shell = await mkdtemp(join(tmpdir(), 'chorono-game-shell-'))
    const assets = join(stage, 'game')
    const builderOutput = join(stage, 'builder')
    const shellFiles = ['package.json', 'main.cjs', 'package.cjs', 'preload.cjs', 'checkpointFile.cjs', 'checkpointIpc.cjs']
    await Promise.all(shellFiles.map(name => copyFile(join(directory, name), join(shell, name))))
    await mkdir(assets)
    await Promise.all(Object.entries(packageData.files).map(([name, bytes]) => writeFile(join(assets, name), bytes, { flag: 'wx' })))
    await build({
      projectDir: shell,
      targets: Platform.MAC.createTarget('dir', Arch.arm64),
      publish: 'never',
      config: {
        appId: `com.chorono.game.g${packageData.identity}`,
        productName: packageData.name,
        extraMetadata: { gameIdentity: packageData.identity },
        electronVersion: require('electron/package.json').version,
        electronDist: join(require('electron'), '../../../..'),
        directories: { output: builderOutput },
        files: [...shellFiles, '!**/node_modules/**'],
        extraResources: [{ from: assets, to: 'game', filter: Object.keys(packageData.files) }],
        npmRebuild: false,
        mac: { category: 'public.app-category.games', identity: '-', timestamp: 'none', hardenedRuntime: false, notarize: false },
      },
    })

    const binaryRoot = join(builderOutput, 'mac-arm64')
    const bundles = (await readdir(binaryRoot, { withFileTypes: true })).filter(file => file.isDirectory() && file.name.endsWith('.app'))
    if (bundles.length !== 1) throw new Error('Expected one standalone game application from the packager.')
    const stagedApp = join(binaryRoot, bundles[0].name)
    const packaged = await readGamePackage(join(stagedApp, 'Contents', 'Resources', 'game'))
    if (packaged.artifact !== packageData.artifact) throw new Error('Packaged game resources changed during assembly.')

    const release = join(outputRoot, `game-${packageData.identity}-${packageData.artifact}`)
    await mkdir(release)
    const appPath = join(release, bundles[0].name)
    try { await rename(stagedApp, appPath) }
    catch (error) { await rmdir(release); throw error }
    return appPath
  } finally {
    await Promise.all([rm(stage, { recursive: true, force: true }), shell && rm(shell, { recursive: true, force: true })])
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, output, ...extra] = process.argv.slice(2)
  if (!input || !output || extra.length) {
    console.error('Usage: node packages/desktop/game/build.mjs <extracted-game-folder> <output-root>')
    process.exitCode = 1
  } else {
    try { console.log(await packageGameMacApp(input, output)) }
    catch (error) { console.error(error.message); process.exitCode = 1 }
  }
}
