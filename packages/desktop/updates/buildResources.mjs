import { mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Include public trust only in a signed release build. Bundle the shared
 * SemVer comparator into the native shell without a new runtime dependency. */
export async function buildUpdateResources(root, workDir, signed, target = 'mac-arm64') {
  const publicKeys = (process.env.CHORONO_UPDATE_PUBLIC_KEYS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const artifactBases = (process.env.CHORONO_UPDATE_ARTIFACT_BASE_URLS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  if (!publicKeys.length && !artifactBases.length) return []
  if (!signed) throw new Error('Update trust requires a Developer ID release build.')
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
  return [{ from, to: 'updates', filter: ['manifest.cjs', 'trust.json'] }]
}
