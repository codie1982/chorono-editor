const { createHash } = require('node:crypto')
const { constants } = require('node:fs')
const { open, readdir, realpath } = require('node:fs/promises')
const { join } = require('node:path')

const ORIGIN = 'chorono-game://player'
const ENTRY = `${ORIGIN}/index.html`
const FILES = Object.freeze({
  'index.html': { type: 'text/html', maxBytes: 64 * 1024 },
  'manifest.json': { type: 'application/json', maxBytes: 4096 },
  'game.js': { type: 'text/javascript', maxBytes: 24 * 1024 ** 2 },
  'game.json': { type: 'application/json', maxBytes: 48 * 1024 ** 2 },
})
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'unsafe-inline'",
  "connect-src 'self' data: blob:", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
  "font-src 'self' data: blob:", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ')

/** Read one bounded regular file through a pinned descriptor. The extra byte
 * catches concurrent growth without allocating beyond the package limit. */
async function readFile(root, name, maxBytes) {
  const file = await open(join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error(`Invalid size for ${name}.`)
    const buffer = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw new Error(`${name} changed while reading the game package.`)
    return buffer.subarray(0, offset)
  } finally { await file.close() }
}

/** Recompute the web export's SHA-256 SRI value over its exact bytes. */
function integrity(bytes) { return 'sha256-' + createHash('sha256').update(bytes).digest('base64') }

/** Parse manifest or minimal game metadata without accepting invalid UTF-8. */
function readJson(bytes, name) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
  catch { throw new Error(`Invalid ${name} in game package.`) }
}

/** Verify the four-file web package and take one bounded byte snapshot for
 * packaging or serving. The runtime still owns complete game/schema validation.
 * The browser receives exactly these verified bytes, never a request-derived path. */
async function readGamePackage(directory) {
  const root = await realpath(directory)
  const entries = await readdir(root, { withFileTypes: true })
  if (entries.length !== Object.keys(FILES).length || entries.some(entry => !Object.hasOwn(FILES, entry.name) || !entry.isFile())) {
    throw new Error('Choose the extracted four-file Chorono game package.')
  }
  const files = Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([name, format]) => [name, await readFile(root, name, format.maxBytes)])))
  const manifest = readJson(files['manifest.json'], 'manifest.json')
  if (!manifest || manifest.version !== 1 || manifest.runtimeVersion !== 1) throw new Error('Unsupported game package manifest or runtime version.')
  if (manifest.contentIntegrity !== integrity(files['game.json'])) throw new Error('Game content integrity check failed.')
  if (manifest.runtimeIntegrity !== integrity(files['game.js'])) throw new Error('Game runtime integrity check failed.')
  if (manifest.indexIntegrity !== undefined && manifest.indexIntegrity !== integrity(files['index.html'])) throw new Error('Game entry integrity check failed.')

  const html = new TextDecoder('utf-8', { fatal: true }).decode(files['index.html'])
  const scripts = html.match(/<script\b[^>]*>/gi) ?? []
  if (scripts.length !== 1 || scripts[0] !== `<script type="module" src="./game.js" integrity="${manifest.runtimeIntegrity}">`) {
    throw new Error('The game entry does not declare its pinned runtime.')
  }

  const content = readJson(files['game.json'], 'game.json')
  const game = Array.isArray(content?.project?.games) ? content.project.games.find(game => game?.id === content.id) : undefined
  if (content?.version !== 1 || typeof content.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(content.id)
    || typeof game?.name !== 'string' || !game.name.trim() || game.name.length > 120) throw new Error('Invalid packaged game identity.')

  const identity = createHash('sha256').update(content.id).digest('hex').slice(0, 20)
  const artifact = createHash('sha256').update(files['manifest.json']).update(files['index.html']).digest('hex').slice(0, 16)
  const name = game.name.normalize('NFC').replace(/[^\p{Letter}\p{Number} -]/gu, '').trim().slice(0, 60) || 'Chorono Game'
  return { files, identity, artifact, name }
}

/** Resolve only the literal origin plus one public filename. Queries, encoded
 * paths, credentials and alternate hosts cannot address any bundled file. */
function gameResourceName(url) {
  const prefix = `${ORIGIN}/`
  if (typeof url !== 'string' || !url.startsWith(prefix)) return undefined
  const name = url.slice(prefix.length)
  return Object.hasOwn(FILES, name) ? name : undefined
}

/** Serve a GET or HEAD from the already verified in-memory package. All other
 * requests fail without filesystem, network or browser navigation side effects. */
function gameResponse(request, files) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
  const name = gameResourceName(request.url)
  if (!name) return new Response(null, { status: 404 })
  const bytes = files[name]
  return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
    'Content-Type': `${FILES[name].type}; charset=utf-8`, 'Content-Length': String(bytes.length),
    'Content-Security-Policy': POLICY, 'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
  } })
}

module.exports = { ENTRY, ORIGIN, gameResourceName, gameResponse, readGamePackage }
