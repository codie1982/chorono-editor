import { createPublicKey, verify } from 'node:crypto'
import { compareSemanticVersions } from '../../../src/lib/version/compareSemanticVersions'

export type ReleaseChannel = 'stable' | 'beta'
export type UpdateTarget = 'mac-arm64' | 'mac-x64' | 'windows-x64' | 'linux-x64'

const artifactExtensions: Readonly<Record<UpdateTarget, string>> = {
  'mac-arm64': '.zip', 'mac-x64': '.zip', 'windows-x64': '.zip', 'linux-x64': '.deb',
}

interface UpdateTrust {
  channel: ReleaseChannel
  target: UpdateTarget
  publicKeys: string[]
  artifactBases: string[]
}

interface UpdateArtifact { url: string; sha512: string; size: number }
interface UpdateManifest {
  version: string
  artifact: UpdateArtifact
  notes?: string
  envelope: { payload: string; signature: string }
}

const payloadLimit = 12_288
const envelopeLimit = 96 * 1024

/** Decode a canonical base64 value so lookalike encodings fail validation. */
function base64(value: unknown): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Invalid release encoding.')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.toString('base64') !== value) throw new Error('Invalid release encoding.')
  return bytes
}

/** Accept only static HTTPS paths suitable for stable cache and identity checks. */
function staticUrl(value: string): URL {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || /%(?:2f|5c|25)|\\/i.test(value))
    throw new Error('The release URL is not allowed.')
  return url
}

/** Normalize and validate trusted build inputs before composing the installer. */
export function normalizeUpdateTrust(trust: UpdateTrust): UpdateTrust {
  if (!['stable', 'beta'].includes(trust.channel) || !Object.hasOwn(artifactExtensions, trust.target) ||
      !trust.publicKeys.length || !trust.artifactBases.length)
    throw new Error('Configure the update channel, Ed25519 public keys and CDN base paths.')
  for (const encoded of trust.publicKeys) {
    if (createPublicKey({ key: base64(encoded), format: 'der', type: 'spki' }).asymmetricKeyType !== 'ed25519')
      throw new Error('The update key must be an Ed25519 public key.')
  }
  return { ...trust, artifactBases: trust.artifactBases.map(value => {
    const url = staticUrl(value)
    if (!url.pathname.endsWith('/')) throw new Error('CDN base paths must end with a slash.')
    return url.href
  }) }
}

/** Authenticate the exact UTF-8 payload before decoding the Server v1 contract.
 * Returns newer releases with the target's package format from a pinned CDN path.
 * The original envelope stays in main for portable activation and elevated Ubuntu validation. */
export function readUpdateManifest(envelope: unknown, trust: UpdateTrust, installed: string): UpdateManifest | null {
  if (!envelope || typeof envelope !== 'object' || !('payload' in envelope) || !('signature' in envelope))
    throw new Error('Invalid release envelope.')
  const { payload, signature } = envelope
  const proof = base64(signature)
  if (typeof payload !== 'string' || Buffer.byteLength(payload) > payloadLimit || proof.length !== 64)
    throw new Error('Invalid release envelope.')
  if (!trust.publicKeys.some(encoded => verify(null, Buffer.from(payload),
    createPublicKey({ key: base64(encoded), format: 'der', type: 'spki' }), proof)))
    throw new Error('The release signature could not be verified.')

  const release = JSON.parse(payload)
  if (!release || Object.keys(release).some(key => !['schema', 'product', 'channel', 'target', 'version', 'artifact', 'notes'].includes(key)) ||
      release.schema !== 1 || release.product !== 'chorono-editor' || release.channel !== trust.channel || release.target !== trust.target ||
      typeof release.version !== 'string' || release.version.length > 80 || release.version.includes('+') ||
      (trust.channel === 'stable' && release.version.includes('-')) ||
      (release.notes !== undefined && (typeof release.notes !== 'string' || release.notes.length > 2000)))
    throw new Error('The release does not match this editor.')
  const { artifact, version, notes } = release
  if (!artifact || Object.keys(artifact).length !== 3 || typeof artifact.url !== 'string' || artifact.url.length > 1024 ||
      base64(artifact.sha512).length !== 64 || !Number.isSafeInteger(artifact.size) || artifact.size <= 0 || artifact.size > 10_000_000_000)
    throw new Error('Invalid release artifact.')
  const url = staticUrl(artifact.url)
  if (!url.pathname.endsWith(artifactExtensions[trust.target]) || !trust.artifactBases.some(value => {
    const base = staticUrl(value)
    return base.origin === url.origin && url.pathname.startsWith(base.pathname)
  })) throw new Error('The release package format or CDN path is not allowed.')
  return compareSemanticVersions(version, installed) > 0
    ? { version, artifact: { ...artifact, url: url.href }, notes, envelope: { payload, signature: proof.toString('base64') } }
    : null
}

/** Fetch the current uncached release through the configured API. Size and
 * timeout bounds apply to the whole body. An empty feed represents withdrawal. */
export async function fetchUpdateManifest(url: URL, trust: UpdateTrust, installed: string, signal: AbortSignal) {
  const response = await fetch(url, {
    cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  })
  if (response.status === 204) return null
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new Error('The update service is temporarily unavailable.')
  }
  const reader = response.body.getReader()
  const bytes: Buffer[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > envelopeLimit) throw new Error('The release envelope is too large.')
      bytes.push(Buffer.from(value))
    }
    return readUpdateManifest(JSON.parse(Buffer.concat(bytes).toString('utf8')), trust, installed)
  } finally { await reader.cancel().catch(() => undefined) }
}
