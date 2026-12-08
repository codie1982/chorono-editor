const { createHash } = require('node:crypto')
const { constants } = require('node:fs')
const { open, readdir, realpath } = require('node:fs/promises')
const { join } = require('node:path')

const ORIGIN = 'chorono-game://player'
const ENTRY = `${ORIGIN}/index.html`
const BEHAVIOR_FILE = 'behavior.wasm'
const BEHAVIOR_PROFILES = new Map([
  [3, { programVersion: 1, registryVersion: 1, abiVersion: 1 }],
  [4, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [5, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [6, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [7, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [8, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [9, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [10, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [11, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [12, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [13, { programVersion: 2, registryVersion: 2, abiVersion: 2 }],
  [14, { programVersion: 2, registryVersion: 3, abiVersion: 2 }],
  [15, { programVersion: 2, registryVersion: 3, abiVersion: 2 }],
  [16, { programVersion: 2, registryVersion: 3, abiVersion: 2 }],
  [17, { programVersion: 2, registryVersion: 3, abiVersion: 2 }],
  [18, { programVersion: 2, registryVersion: 4, abiVersion: 2 }],
  [19, { programVersion: 2, registryVersion: 5, abiVersion: 2 }],
  [20, { programVersion: 2, registryVersion: 6, abiVersion: 2 }],
  [21, { programVersion: 2, registryVersion: 7, abiVersion: 2 }],
  [22, { programVersion: 2, registryVersion: 7, abiVersion: 2 }],
  [23, { programVersion: 2, registryVersion: 8, abiVersion: 2 }],
  [24, { programVersion: 2, registryVersion: 9, abiVersion: 2 }],
  [25, { programVersion: 2, registryVersion: 9, abiVersion: 2 }],
  [26, { programVersion: 2, registryVersion: 10, abiVersion: 2 }],
  [27, { programVersion: 2, registryVersion: 11, abiVersion: 2 }],
  [28, { programVersion: 2, registryVersion: 11, abiVersion: 2 }],
])
const FILES = Object.freeze({
  'index.html': { type: 'text/html', maxBytes: 64 * 1024 },
  'manifest.json': { type: 'application/json', maxBytes: 4096 },
  'game.js': { type: 'text/javascript', maxBytes: 24 * 1024 ** 2 },
  'game.json': { type: 'application/json', maxBytes: 48 * 1024 ** 2 },
  [BEHAVIOR_FILE]: { type: 'application/wasm', maxBytes: 64 * 1024 },
})
const LEGACY_FILES = Object.keys(FILES).filter(name => name !== BEHAVIOR_FILE)
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'unsafe-inline'",
  "connect-src 'self' data: blob:", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
  "font-src 'self' data: blob:", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ')
const WASM_POLICY = POLICY.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")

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

/** Verify the manifest's exact file set and take one bounded byte snapshot.
 * Players 1 and 2 use four files. Players 3 and later pin the required WASM resource.
 * The runtime owns complete behavior program and game schema validation. */
async function readGamePackage(directory) {
  const root = await realpath(directory)
  const entries = await readdir(root, { withFileTypes: true })
  if (!entries.some(entry => entry.name === 'manifest.json' && entry.isFile())) throw new Error('Choose an extracted Chorono game package with a regular manifest.json.')
  const manifestBytes = await readFile(root, 'manifest.json', FILES['manifest.json'].maxBytes)
  const manifest = readJson(manifestBytes, 'manifest.json')
  const expectedBehavior = BEHAVIOR_PROFILES.get(manifest?.runtimeVersion)
  if (manifest?.version !== 1 || (![1, 2].includes(manifest.runtimeVersion) && !expectedBehavior)) {
    throw new Error('Unsupported game package manifest or runtime version.')
  }
  const names = expectedBehavior ? Object.keys(FILES) : LEGACY_FILES
  if (entries.length !== names.length || entries.some(entry => !names.includes(entry.name) || !entry.isFile())) {
    throw new Error(`Choose the extracted ${expectedBehavior ? 'five-file' : 'four-file'} Chorono game package.`)
  }
  const files = Object.fromEntries(await Promise.all(names.map(async name => [name,
    name === 'manifest.json' ? manifestBytes : await readFile(root, name, FILES[name].maxBytes),
  ])))
  if (manifest.contentIntegrity !== integrity(files['game.json'])) throw new Error('Game content integrity check failed.')
  if (manifest.runtimeIntegrity !== integrity(files['game.js'])) throw new Error('Game runtime integrity check failed.')
  if (manifest.indexIntegrity !== undefined && manifest.indexIntegrity !== integrity(files['index.html'])) throw new Error('Game entry integrity check failed.')
  if (expectedBehavior) {
    const behavior = manifest.behavior
    if (!behavior || Object.entries(expectedBehavior).some(([key, version]) => behavior[key] !== version)) {
      throw new Error('Unsupported game behavior program, registry or WASM ABI version.')
    }
    if (behavior.wasmIntegrity !== integrity(files[BEHAVIOR_FILE])) throw new Error('Game behavior WASM integrity check failed.')
    if (!WebAssembly.validate(files[BEHAVIOR_FILE])) throw new Error('Invalid game behavior WASM module.')
  }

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
  return { files: Object.freeze(files), identity, artifact, name }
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
  if (!name || !Object.hasOwn(files, name)) return new Response(null, { status: 404 })
  const bytes = files[name]
  const type = FILES[name].type
  return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
    'Content-Type': name === BEHAVIOR_FILE ? type : `${type}; charset=utf-8`, 'Content-Length': String(bytes.length),
    'Content-Security-Policy': Object.hasOwn(files, BEHAVIOR_FILE) ? WASM_POLICY : POLICY,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
  } })
}

module.exports = { ENTRY, ORIGIN, gameResourceName, gameResponse, readGamePackage }
