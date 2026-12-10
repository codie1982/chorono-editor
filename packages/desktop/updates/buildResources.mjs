import { chmod, copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Embed validated public trust in the native shell. Windows receives the
 * version marker used by portable activation and Ubuntu gets a system helper
 * outside ASAR so PolicyKit can run it from a root-owned installation. */
export async function buildUpdateResources(root, workDir, { signedMac, target, version }) {
  const publicKeys = (process.env.CHORONO_UPDATE_PUBLIC_KEYS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const artifactBases = (process.env.CHORONO_UPDATE_ARTIFACT_BASE_URLS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const extraResources = []
  if (!publicKeys.length && !artifactBases.length) return { files: [], extraResources }
  if (target?.startsWith('mac-') && !signedMac) throw new Error('Mac update trust requires a Developer ID release build.')
  await mkdir(workDir, { recursive: true })
  const from = await mkdtemp(join(workDir, 'update-config-'))
  const bundle = join(from, 'manifest.cjs')
  await build({
    entryPoints: [join(root, 'packages/desktop/updates/manifest.ts')], outfile: bundle,
    platform: 'node', format: 'cjs', target: 'node22', bundle: true,
  })
  const { normalizeUpdateTrust } = createRequire(import.meta.url)(bundle)
  const trust = normalizeUpdateTrust({
    channel: process.env.CHORONO_UPDATE_CHANNEL ?? 'stable', target, publicKeys, artifactBases,
  })
  await writeFile(join(from, 'trust.json'), JSON.stringify(trust), { mode: 0o600 })
  if (target === 'windows-x64') {
    await writeFile(join(from, 'windows-release.json'), JSON.stringify({ target, version }))
    extraResources.push({ from, to: 'update-assets', filter: ['windows-release.json'] })
  }
  if (target === 'linux-x64') {
    const installer = join(from, 'install-deb.py')
    await copyFile(new URL('./install-deb.py', import.meta.url), installer)
    await chmod(installer, 0o755)
    extraResources.push({ from, to: 'update-assets', filter: ['install-deb.py', 'trust.json'] })
  }
  return { files: [{ from, to: 'updates', filter: ['manifest.cjs', 'trust.json'] }], extraResources }
}
