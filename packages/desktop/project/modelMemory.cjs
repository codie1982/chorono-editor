const { totalmem } = require('node:os')
const { join } = require('node:path')
const { readFile, writeFile, rename, unlink } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')

// electron-builder copies the host-neutral policy into the application.
const packagedPolicy = join(__dirname, 'modelProfiles.cjs')
const { limitsFor } = require('node:fs').existsSync(packagedPolicy)
  ? require(packagedPolicy) : require('../../../src/lib/resources/modelProfiles.cjs')
let launch = limitsFor(0, 'standard')

/** Only Desktop startup can select a larger file ceiling. Project files
 * and renderer requests do not provide memory policy. */
function configureModelMemory(gib, mode) { launch = limitsFor(gib, mode) }

const preferences = profile => join(profile, 'model-memory.json')
function supported(mode, gib) {
  return mode === 'auto' || mode === 'standard' || (mode === 'medium' && gib >= 6) || (mode === 'studio' && gib >= 8)
}

// Only a preference is persisted. Recompute the hardware ceiling at every launch.
async function readModelMemory(profile, bytes = totalmem()) {
  const gib = Math.floor(bytes / 1024 ** 3)
  try {
    const mode = JSON.parse(await readFile(preferences(profile), 'utf8')).mode
    if (supported(mode, gib)) return { gib, mode }
  } catch { /* First launch or unreadable preferences. */ }
  return { gib, mode: 'auto' }
}

async function saveModelMemory(profile, gib, mode) {
  if (!supported(mode, gib)) return false
  const file = preferences(profile)
  const temp = file + '.' + randomUUID()
  try {
    await writeFile(temp, JSON.stringify({ mode }), { flag: 'wx', mode: 0o600 })
    await rename(temp, file)
    return true
  } catch {
    await unlink(temp).catch(() => {})
    return false
  }
}

module.exports = { readModelMemory, saveModelMemory, configureModelMemory, profile: () => launch }
