import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const manifest = JSON.parse(await readFile(new URL('../compatibility/playback.json', import.meta.url), 'utf8'))
const { values } = parseArgs({ options: {
  workspace: { type: 'string' },
  target: { type: 'string' },
  scene: { type: 'string' },
  require: { type: 'string', multiple: true, default: [] },
} })

const versionSources = [
  ['package.json', contents => JSON.parse(contents).version],
  ['VERSION', contents => contents.trim()],
  ['pubspec.yaml', /^version:\s*([^\s]+)/m],
  ['pyproject.toml', /^version\s*=\s*"([^"]+)"/m],
  ['chorono-sdk/build.gradle.kts', /coordinates\([^\n]+, "([^"]+)"\)/],
  ['build.gradle.kts', /^version\s*=\s*"([^"]+)"/m],
  ['CMakeLists.txt', /project\([^)]*\bVERSION\s+([\d.]+)/i],
  ['chorono-player.php', /^\s*\*\s*Version:\s*([^\s]+)/im],
  ['appinfo.json', contents => JSON.parse(contents).version],
  ['AppScope/app.json5', /["']?versionName["']?\s*:\s*["']([^"']+)/],
  ['config.xml', /<widget[^>]*\bversion="([^"]+)"/],
]

/** Read declared versions without invoking platform build tools. */
async function localVersion(path) {
  for (const [file, readVersion] of versionSources) {
    const contents = await readFile(join(path, file), 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (contents === undefined) continue
    const version = typeof readVersion === 'function' ? readVersion(contents) : contents.match(readVersion)?.[1]
    if (version) return { version, file, contents }
  }
  return {}
}

/** Read the actual package declarations from sibling checkouts and catch a
 * version bump without its corresponding compatibility entry. Unregistered
 * packages appear as inventory with unverified features. */
async function checkWorkspace(workspace) {
  const packages = (await readdir(workspace, { withFileTypes: true })).filter(entry =>
    entry.isDirectory() && entry.name.startsWith('chorono-')
    && !['chorono-editor', 'chorono-web', 'chorono-server', 'chorono-render'].includes(entry.name))
  const registered = new Map(Object.entries(manifest.targets).map(([id, target]) => [target.repo, [id, target]]))
  const discovered = await Promise.all(packages.map(async ({ name }) => {
    const { version, file, contents } = await localVersion(join(workspace, name))
    const entry = registered.get(name)
    if (!entry) {
      const current = version ?? 'undeclared'
      return [name.slice('chorono-'.length), { current, releases: { [current]: {} } }]
    }
    const [id, target] = entry
    if (target.current !== version) {
      console.error(`${name}: registry has ${target.current}, ${file ?? 'checkout'} declares ${version ?? 'no version'}.`)
      process.exitCode = 1
    }
    if (id === 'player' && file === 'package.json') {
      const dependency = JSON.parse(contents).peerDependencies?.['@chorono/runtime']
      if (dependency !== manifest.targets.runtime.current) {
        console.error(`Player pins runtime ${dependency}, registry has ${manifest.targets.runtime.current}.`)
        process.exitCode = 1
      }
    }
    const current = version ?? 'undeclared'
    return [id, {
      current,
      releases: Object.hasOwn(target.releases, current) ? target.releases : { ...target.releases, [current]: {} },
    }]
  }))
  return { ...manifest.targets, ...Object.fromEntries(discovered.sort(([a], [b]) => a.localeCompare(b))) }
}

/** Use exported requirements, with filename and layer detection for older web
 * exports. An unlabelled file cannot establish its format compatibility. */
async function sceneFeatures(file) {
  const scene = JSON.parse(await readFile(file, 'utf8'))
  if (!scene || !Array.isArray(scene.layers)) throw new Error('Expected a scene with a layers array.')
  if (typeof scene.formatVersion !== 'string' || !scene.formatVersion.startsWith('1.')) {
    throw new Error(`Unsupported Chorono scene format: ${scene.formatVersion ?? 'missing version'}.`)
  }
  const requirements = scene.playbackRequirements
  if ('playbackRequirements' in scene && (!requirements || requirements.version !== manifest.contractVersion
    || !Array.isArray(requirements.features) || !requirements.features.every(feature => typeof feature === 'string'))) {
    throw new Error(`Unsupported playback contract in ${file}.`)
  }
  if (!requirements && !file.endsWith('.web-player.json')) {
    throw new Error('Scene has no playback requirements. Export Web Player Scene JSON or check explicit features with --require.')
  }
  const features = [...(requirements?.features ?? ['web-player-json'])]
  if (scene.layers.some(layer => layer?.type === 'model3d')) features.push('boxed-3d')
  if (Array.isArray(scene.stateMachines) && scene.stateMachines.some(machine =>
    Array.isArray(machine?.transitions) && machine.transitions.some(transition => ['>=', '<='].includes(transition?.guard?.op)))) {
    features.push('state-machine-inclusive-guards')
  }
  return features
}

try {
  const features = [...new Set([...values.require, ...(values.scene ? await sceneFeatures(values.scene) : [])])]
  for (const feature of features) {
    if (!Object.hasOwn(manifest.features, feature)) throw new Error(`Unregistered playback feature: ${feature}.`)
  }
  for (const [id, target] of Object.entries(manifest.targets)) {
    if (!/^\d+\.\d+\.\d+$/.test(target.current) || !Object.hasOwn(target.releases, target.current)) {
      throw new Error(`Missing current release entry for ${id}@${target.current}.`)
    }
    for (const [version, release] of Object.entries(target.releases)) {
      for (const [feature, state] of Object.entries(release)) {
        if (!Object.hasOwn(manifest.features, feature) || !['supported', 'conditional', 'unsupported'].includes(state)) {
          throw new Error(`Invalid compatibility entry for ${id}@${version}: ${feature}=${state}.`)
        }
      }
    }
  }
  const targets = values.workspace ? await checkWorkspace(values.workspace) : manifest.targets

  const [targetId, requestedVersion] = values.target?.split('@') ?? []
  if (targetId && !Object.hasOwn(targets, targetId)) throw new Error(`Unknown target: ${targetId}.`)
  const rows = Object.entries(targets).filter(([id]) => !targetId || targetId === id).map(([id, target]) => {
    const version = requestedVersion ?? target.current
    if (!Object.hasOwn(target.releases, version)) throw new Error(`Unregistered release: ${id}@${version}.`)
    const release = target.releases[version]
    const report = Object.fromEntries((features.length ? features : Object.keys(manifest.features))
      .map(feature => [feature, release[feature] ?? 'unverified']))
    if (features.length && Object.values(report).some(state => state === 'unsupported' || state === 'unverified')) {
      process.exitCode = 1
    }
    return { target: id, version, ...report }
  })
  console.table(rows)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
