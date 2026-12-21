const { createHash } = require('node:crypto')
const { rename, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { projectPath, readBounded } = require('../project/files.cjs')
const { captureBindings } = require('./captureBindings.cjs')
const { deliveredPasses, isDataPass, planeFormats, planeBytes } = require('./passes.cjs')

const maxMappingBytes = 4 * 1024 ** 2
const identityPass = pass => pass === 'objectId' || pass === 'materialId'

/** Resolve stable scene keys to unfiltered uint32 handles. Fail closed on a
 * collision, ambiguous slot or untagged geometry. Zero always means a miss. */
function bindPlanes(primitives, passes, target, history = false) {
  const groupCounts = new Map()
  const identities = {}, bindings = {}
  let found = false
  function handle(key) {
    const text = JSON.stringify(key)
    const id = createHash('sha256').update(text).digest().readUInt32LE(0)
    if (!id || (identities[id] && JSON.stringify(identities[id]) !== text))
      throw Error('Render identity collision. Choose a different scene object ID.')
    identities[id] = key
    return id
  }
  for (const { instance, extras, slot, primitiveOccurrenceId } of primitives) {
    const imported = extras?.choronoMaterialSlots
    const instanceId = instance ?? '@primitive'
    const objectId = instance ? imported?.ownerId : extras?.choronoPrimitiveId
    const index = extras?.choronoRenderSlots?.[slot] ?? slot
    if (!Number.isSafeInteger(index) || index < 0) throw Error('Invalid render material slot.')
    const slotId = instance ? imported?.slots?.[index]?.id ?? (imported?.meshId && imported.meshId + '/' + index)
      : String(index)
    if (![instanceId, objectId, slotId].every(id => typeof id === 'string' && id.length && id.length <= 512))
      throw Error('ID and visibility passes require captured model or primitive IDs. Recapture the scene without unbound geometry.')
    const selected = target?.mode === 'visible' && instanceId === target.instanceId &&
      (instanceId !== '@primitive' || objectId === target.nodeId)
    found ||= selected
    bindings[primitiveOccurrenceId] = [handle([instanceId, objectId]), handle([instanceId, objectId, slotId]), selected]
    if (history) {
      const binding = bindings[primitiveOccurrenceId]
      const ordinal = groupCounts.get(binding[1]) ?? 0
      groupCounts.set(binding[1], ordinal + 1)
      // Separate repeated draw groups in capture order. Retain the first
      // material handle, and keep the extra handles private to the history.
      if (ordinal) binding.push(handle([instanceId, objectId, slotId, ordinal]))
    }
  }
  for (const binding of Object.values(bindings)) {
    if (binding.length === 4) delete identities[binding[3]]
  }
  if (passes.includes('visibleMask') && !found) throw Error('The visible mask target is missing from the capture.')
  return { identities, bindings }
}

/** Prepare an explicit, per-frame CLI request. No data files or second GLB
 * read for legacy jobs. Native writes only the planes selected here. */
async function preparePlanes(root, scene, selected, target, signal, ao, history, processing) {
  const passes = selected.filter(isDataPass)
  if (!passes.length && !history && !processing) return
  // The engine validates the option values before allocating buffers. Never
  // let processing override plane names, object mappings or history ownership.
  if (processing && (!Object.keys(processing).length ||
    Object.keys(processing).some(key => !['giDenoiser','toonAA'].includes(key))))
    throw Error('Unsupported native processing option.')
  const needsIds = !!history || passes.some(pass => identityPass(pass) || pass === 'visibleMask')
  const { bindings, identities } = needsIds
    ? bindPlanes((await captureBindings(root, scene, signal)).primitives, passes, target, !!history)
    : { bindings: {} }
  const native = passes.filter(pass => pass !== 'dof')
  if (passes.includes('dof') && !native.includes('depth')) native.push('depth')
  const request = join(root, 'passes.json')
  await writeFile(request, JSON.stringify({ version: 1, passes: native, bindings, ao, history, ...processing }), { signal })
  return { request, passes, identities }
}

/** Filenames use the validated channel enum and a queue-owned frame number. */
function suffix(pass) { return pass === 'identities' ? 'identities.json' : pass + '.' + planeFormats[pass] }

/** Move a complete pose into the job. The caller commits these hashes only
 * after Beauty and all native files succeed, so interrupted poses are retried. */
async function storePlanes(plan, native, output, index, vendor, settings) {
  if (!plan) return
  const records = {}
  const names = [...plan.passes]
  if (names.some(identityPass)) {
    const text = JSON.stringify(plan.identities)
    if (Buffer.byteLength(text) > maxMappingBytes) throw Error('Render identity table exceeds 4 MiB.')
    await writeFile(join(native, suffix('identities')), text)
    names.push('identities')
  }
  for (const pass of names) {
    const source = join(native, suffix(pass))
    const record = await vendor.frameRecord(source)
    if (pass !== 'identities' && record.byteLength !== settings.width * settings.height * planeBytes(pass))
      throw Error('Invalid native plane size for ' + pass)
    await rename(source, join(output, vendor.frameName(index, suffix(pass))))
    records[pass] = record
  }
  return records
}

/** Read and verify the same bytes used by preview, sampling and recovery.
 * The index is bounded by the completed prefix. Paths never come from IPC. */
async function readPlane(job, index, pass, vendor) {
  const { settings: { width, height }, frames } = job.state
  const passes = deliveredPasses(job.state)
  if (!Number.isInteger(index) || index < 0 || index >= frames.length ||
      (pass === 'identities' ? !passes.some(identityPass) : !isDataPass(pass) || !passes.includes(pass)))
    throw Error('This data channel was not rendered.')
  const size = pass === 'identities' ? maxMappingBytes : width * height * planeBytes(pass)
  const record = frames[index].planes?.[pass]
  const path = projectPath(job.directory, vendor.frameName(index, suffix(pass)))
  const bytes = await readBounded(path, size)
  if (!record || bytes.length !== record.byteLength || (pass !== 'identities' && bytes.length !== size) ||
      createHash('sha256').update(bytes).digest('hex') !== record.sha256)
    throw Error('The rendered data changed on disk.')
  return bytes
}

/** Read an exact, top-left origin pixel without sending raw frames or paths
 * over the desktop bridge. A zero scalar/normal denotes background. */
async function samplePlane(job, index, pass, x, y, vendor) {
  const { width, height } = job.state.settings
  if (!isDataPass(pass) || !Number.isInteger(x) || x < 0 || x >= width || !Number.isInteger(y) || y < 0 || y >= height)
    throw Error('Choose a data channel and an in-frame pixel.')
  const bytes = await readPlane(job, index, pass, vendor)
  const offset = (y * width + x) * planeBytes(pass)
  if (identityPass(pass)) {
    const value = bytes.readUInt32LE(offset)
    const identity = value && JSON.parse(await readPlane(job, index, 'identities', vendor))[value]
    if (value && (!Array.isArray(identity) || identity.length !== (pass === 'objectId' ? 2 : 3) ||
      !identity.every(id => typeof id === 'string' && id.length <= 512))) throw Error('Missing render identity.')
    return { value, identity: identity || undefined, unit: 'uint32' }
  }
  if (require('./passes.cjs').isColorPlane(pass)) return { value: [0,4,8,12].map(i => bytes.readFloatLE(offset + i)), unit: 'premultiplied linear RGBA' }
  if (pass === 'sampleAO') return { value: bytes.readFloatLE(offset), unit: 'coverage-weighted accessibility' }
  if (pass === 'ao') return { value: bytes.readFloatLE(offset), unit: 'accessibility' }
  if (planeBytes(pass) === 12 && pass !== 'normal')
    return { value: [0, 4, 8].map(i => bytes.readFloatLE(offset + i)), unit: 'premultiplied linear RGB' }
  if (pass === 'normal') return { value: [0, 4, 8].map(i => bytes.readFloatLE(offset + i)), unit: 'world XYZ' }
  return { value: bytes.readFloatLE(offset), unit: pass === 'giDepthMean' ? 'mean bounces' : pass === 'depth' ? 'camera Z (scene units)' : 'coverage' }
}

/** Convert to premultiplied BGRA for Electron only. Depth is white near,
 * black at infinity, normals map [-1,1] to RGB. Mask compositing uses actual
 * coverage as alpha. No quantized value is used for data readback. */
function previewPlane(bytes, pass, coverage = false) {
  const count = bytes.length / planeBytes(pass)
  const bitmap = Buffer.alloc(count * 4)
  const byte = x => Math.round(255 * Math.max(0, Math.min(1, x)))
  for (let i = 0; i < count; ++i) {
    const p = i * 4
    bitmap[p + 3] = 255
    if (pass === 'normal') {
      const x = bytes.readFloatLE(p * 3), y = bytes.readFloatLE(p * 3 + 4), z = bytes.readFloatLE(p * 3 + 8)
      if (x || y || z) {
        bitmap[p] = byte(.5 + z * .5)
        bitmap[p+1] = byte(.5 + y * .5)
        bitmap[p+2] = byte(.5 + x * .5)
      }
    } else if (pass === 'contactDelta' || pass === 'denoiseDelta') {
      for (let c = 0; c < 3; c++) {
        const v = bytes.readFloatLE(p * 3 + c * 4)
        bitmap[p + 2 - c] = byte(.5 + .5 * v / (.05 + Math.abs(v)))
      }
    } else if (planeBytes(pass) === 12 && pass !== 'normal') {
      for (let c = 0; c < 3; c++) {
        const v = Math.max(0, bytes.readFloatLE(p * 3 + c * 4))
        bitmap[p + 2 - c] = byte(Math.pow(v / (1 + v), 1 / 2.2))
      }
    } else if (identityPass(pass)) {
      bitmap.writeUInt32LE((bytes.readUInt32LE(p) & 0xffffff) + 0xff000000, p)
    } else {
      const v = bytes.readFloatLE(p)
      const gray = byte(pass === 'giDepthMean' ? v / 4 : pass === 'depth' && v ? 1 / (1 + v) : v)
      bitmap[p] = bitmap[p+1] = bitmap[p+2] = gray
      if (coverage) bitmap[p+3] = gray
    }
  }
  return bitmap
}

module.exports = { suffix, preparePlanes, storePlanes, readPlane, samplePlane, previewPlane, bindPlanes, identityPass }
