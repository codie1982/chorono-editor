import { execFileSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Arch, build, Platform } from 'electron-builder'
import { retainLatestDesktopBuild } from './desktopBuildRetention.mjs'
import { buildIntegratedRender } from './render/buildRender.mjs'
import { verifyRenderRevision } from './render/revision.mjs'
import { verifyRenderBridge } from './render/verifyRuntime.mjs'
import { prepareStandaloneResources } from './standaloneResources.mjs'
import { buildUpdateResources } from './updates/buildResources.mjs'
import { verifyDeveloperId } from './updates/verifyDeveloperId.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const require = createRequire(import.meta.url)
const { updateTarget } = require('./updates/targets.cjs')
const { scheme } = require('./examples/protocol.cjs')
const releaseTargets = {
  'darwin-arm64': [Platform.MAC, Arch.arm64, 'dir'],
  'darwin-x64': [Platform.MAC, Arch.x64, 'dir'],
  'win32-x64': [Platform.WINDOWS, Arch.x64, 'zip'],
  'linux-x64': [Platform.LINUX, Arch.x64, 'deb'],
}

/** Builds the production renderer and assembles a local macOS ARM64 bundle.
 * The traced server, public assets, and Next static chunks are read-only bundle
 * resources. Packaging uses workspace-pinned tools and excludes dotenv files.
 */
function buildMacApp() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('This desktop prototype targets macOS on Apple silicon.')
  }

  return runDesktopBuild(buildRenderer)
}

/** Build the Game player and standalone renderer under the desktop build lock. */
function buildRenderer() {
  const game = spawnSync(process.execPath, [join(root, 'scripts', 'build-game-runtime.mjs')], { cwd: root, stdio: 'inherit' })
  if (game.error) throw game.error
  if (game.status !== 0) throw new Error(`Desktop Game player build failed (${game.status ?? game.signal}).`)
  const next = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], {
    cwd: root,
    env: {
      ...process.env, CHORONO_DESKTOP_BUILD: '1', NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_CHORONO_DESKTOP_VERSION: require('./package.json').version,
      NEXT_PUBLIC_CHORONO_ANALYTICS_ENABLED: process.env.NEXT_PUBLIC_CHORONO_ANALYTICS_ENABLED ?? '1',
    },
    stdio: 'inherit',
  })
  if (next.error) throw next.error
  if (next.status !== 0) throw new Error(`Desktop renderer build failed (${next.status ?? next.signal}).`)
}

/** Package a completed standalone build, including its traced dependencies. */
export function packageMacApp() {
  return runDesktopBuild()
}

/** A smoke build may opt out of pruning other outputs under the same build lock. */
function runDesktopBuild(prepare) {
  const output = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build', 'desktop'))
  const preserveOthers = process.argv.includes('--preserve-other-builds')
  if (preserveOthers && !process.env.CHORONO_DESKTOP_OUTPUT_ROOT) throw new Error('Set a separate CHORONO_DESKTOP_OUTPUT_ROOT for smoke builds.')
  return retainLatestDesktopBuild(root, output, packageInto, prepare, { preserveOthers })
}

/** Assemble the app in private staging and include a DMG for signed releases. */
async function packageInto(output, target = releaseTargets['darwin-arm64'], release = false) {
  const [platform, arch, format] = target
  process.env.electron_config_cache ??= join(root, 'node_modules', '.cache', 'electron')
  const signingIdentity = process.env.CHORONO_DESKTOP_SIGNING_IDENTITY
  const signed = platform === Platform.MAC && Boolean(signingIdentity && signingIdentity !== '-')
  const withDmg = release && signed
  const updateResources = await buildUpdateResources(root, output, {
    signedMac: signed, target: updateTarget(platform.nodeName, arch === Arch.arm64 ? 'arm64' : 'x64'),
    version: require('./package.json').version,
  })
  const reviewRender = process.env.CHORONO_REVIEW_RENDER_RUNTIME
  const packagedRender = process.env.CHORONO_PACKAGED_RENDER_RUNTIME
  if ((reviewRender || process.env.RELEASE_MODE === 'review') && (signed || updateResources.files.length)) throw new Error('Review runtimes cannot produce update-enabled packages.')
  if (packagedRender && platform === Platform.MAC) throw new Error('Developer ID packages must build the pinned Render source.')
  const suppliedRender = packagedRender ?? reviewRender
  const render = suppliedRender ? resolve(suppliedRender) : await buildIntegratedRender(root)
  await verifyRenderRevision(render)
  await verifyRenderBridge(render)
  const server = await prepareStandaloneResources(root)

  await build({
    projectDir: here,
    targets: platform.createTarget(withDmg ? [format, 'dmg'] : format, arch),
    publish: 'never',
    config: {
      appId: 'com.chorono.editor',
      productName: 'Chorono Editor',
      protocols: [{ name: 'Chorono Example', schemes: [scheme] }],
      electronVersion: require('electron/package.json').version,
      // Local smoke packages can use the installed, pinned Electron binary.
      // Release builds keep the packager's normal download and verification.
      ...(reviewRender && !release ? { electronDist: join(dirname(require.resolve('electron/package.json')), 'dist') } : {}),
      directories: { output },
      afterPack: async ({ appOutDir, packager }) => {
        const runtime = join(packager.getResourcesDir(appOutDir), 'chorono-render')
        await verifyRenderRevision(runtime)
        await verifyRenderBridge(runtime)
      },
      files: [
        { from: join(root, 'src/lib/resources'), to: 'project', filter: ['modelProfiles.cjs'] },
        'main.cjs', 'editorHost.cjs', 'diagnosticCrashes.cjs', 'updateSite.cjs', 'preload.cjs',
        'examples/*.cjs', '!examples/*.test.cjs', 'hub/*.cjs', 'project/*.cjs', 'project/game-folders.json',
        'render/*.cjs', 'updates/*.cjs', 'game/checkpointFile.cjs', 'game/checkpointIpc.cjs',
        ...updateResources.files, 'package.json', '!**/node_modules/**',
      ],
      npmRebuild: false,
      extraResources: [
        // Standalone runtime needs modules, not workspace CLI links with untraced targets.
        { from: server, to: 'editor', filter: ['**/*', '!**/.env*', '!**/.chorono{,/**}', '!**/.mcp.json', '!**/.bin{,/**}', '!**/@codie1982/chorono{,/**}'] },
        { from: join(server, 'node_modules'), to: 'editor/node_modules', filter: ['**/*', '!**/.bin{,/**}', '!**/@codie1982/chorono{,/**}'] },
        { from: join(root, '.next', 'static'), to: 'editor/.next/static' },
        { from: join(root, 'public'), to: 'editor/public' },
        { from: render, to: 'chorono-render' },
        ...updateResources.extraResources,
      ],
      mac: { icon: join(here, 'branding', 'chorono-editor.icns'), category: 'public.app-category.graphics-design', identity: signed ? signingIdentity : '-', timestamp: signed ? undefined : 'none', hardenedRuntime: signed, notarize: signed },
      ...(withDmg ? {
        dmg: { artifactName: 'Chorono-Editor-${version}-mac-${arch}.dmg', writeUpdateInfo: false },
        artifactBuildCompleted: finalizeReleaseDmg,
      } : {}),
      win: { target: 'zip', artifactName: 'Chorono-Editor-${version}-windows-x64.${ext}', signAndEditExecutable: false },
      linux: { target: 'deb', artifactName: 'Chorono-Editor-${version}-ubuntu-x64.${ext}', category: 'Graphics',
        maintainer: 'Chorono <support@chorono.com>', synopsis: 'Chorono Editor', executableName: 'chorono-editor' },
      deb: {
        packageName: 'chorono-editor',
        ...(platform === Platform.LINUX && updateResources.files.length ? {
          fpm: ['--depends', 'pkexec | policykit-1', '--depends', 'openssl (>= 3)', '--depends', 'python3'],
        } : {}),
      },
      extraMetadata: { homepage: 'https://chorono.com', description: 'Chorono Editor', author: 'Chorono <support@chorono.com>' },
    },
  })
}

/**
 * Sign the completed DMG before electron-builder disposes of its signing keychain.
 * Reuse the app's Developer ID and notarization credentials. Reject the artifact
 * if signing, Apple notarization, or validation of the stapled ticket fails.
 */
async function finalizeReleaseDmg({ file, target, packager }) {
  if (target?.name !== 'dmg') return
  const { keychainFile } = await packager.codeSigningInfo.value
  const identifier = 'com.chorono.editor.disk-image'
  const sign = ['--sign', packager.platformSpecificBuildOptions.identity, '--timestamp', '--identifier', identifier]
  if (keychainFile) sign.push('--keychain', keychainFile)
  execFileSync('/usr/bin/codesign', [...sign, file], { stdio: 'inherit' })
  verifyDeveloperId(file, identifier)
  await packager.helper.notarizeIfProvided(file)
  execFileSync('/usr/bin/xcrun', ['stapler', 'validate', file], { stdio: 'inherit' })
}

/** Assemble a distribution on its native OS and CPU after building Next there. */
async function buildRelease() {
  const target = releaseTargets[`${process.platform}-${process.arch}`]
  if (!target || !process.env.CHORONO_DESKTOP_OUTPUT_ROOT) throw new Error('Use a supported native host and set CHORONO_DESKTOP_OUTPUT_ROOT.')
  if (process.platform !== 'darwin') process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
  if (process.platform !== 'darwin') delete process.env.CSC_LINK
  delete process.env.WIN_CSC_LINK
  buildRenderer()
  const output = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT)
  await packageInto(output, target, true)
  if (process.platform === 'darwin') {
    const archive = join(output, `Chorono-Editor-${require('./package.json').version}-mac-${process.arch}.zip`)
    const bundle = join(output, process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Chorono Editor.app')
    const zip = spawnSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive], { stdio: 'inherit' })
    if (zip.error) throw zip.error
    if (zip.status !== 0) throw new Error('The macOS release archive could not be created.')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--release')) await buildRelease()
  else await buildMacApp()
}
