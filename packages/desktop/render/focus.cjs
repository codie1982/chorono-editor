const { setImmediate: yieldToHost } = require('node:timers/promises')
const { focusSettings } = require('./passes.cjs')

/** Reconstruct an optional focus layer from little-endian premultiplied linear
 * Beauty and axial Z, in scene units. Radius grows with inverse-depth error.
 * Two separable tent gathers use source footprint at discontinuities. A nearer
 * surface may spread over a farther one, never the reverse when protection is on.
 * No hidden surfaces are reconstructed. Yield between strips and own only one
 * scratch raster plus the output. Input buffers are immutable. */
async function refocus(raw, depth, width, height, settings, signal) {
  const { distance, radius, protectEdges } = focusSettings(settings)
  const count = width * height
  if (count > 2048 ** 2 || raw.length !== count * 16 || depth.length !== count * 4)
    throw Error('Depth and Beauty dimensions must match.')
  const z = new Float32Array(count), blur = new Float32Array(count)
  const scratch = new Float32Array(4 * count), result = new Float32Array(4 * count)
  for (let i = 0; i < count; i++) {
    z[i] = depth.readFloatLE(i * 4)
    if (!Number.isFinite(z[i]) || z[i] < 0) throw Error('Invalid Z sample.')
    blur[i] = z[i] ? radius * Math.min(1, Math.abs(1 - distance / z[i])) : radius
    for (let c = 4*i; c < 4*i + 4; c++) {
      result[c] = raw.readFloatLE(4*c)
      if (!Number.isFinite(result[c])) throw Error('Invalid Beauty sample.')
    }
  }
  /** Normalize each tent independently to preserve constant colors and alpha. */
  async function axis(input, output, stride, length) {
    for (let i = 0; i < count; i++) {
      if (i % 16384 === 0) { await yieldToHost(); signal?.throwIfAborted() }
      const p = Math.floor(i / stride) % length
      const center = z[i] || Infinity
      let r = 0, g = 0, b = 0, a = 0, total = 0
      for (let d = -Math.min(radius, p); d <= Math.min(radius, length - p - 1); d++) {
        const j = i + stride*d
        const other = z[j] || Infinity
        if (protectEdges && other > center * 1.01 && other !== Infinity) continue
        const reach = other < center ? blur[j] : blur[i]
        if (Math.abs(d) > reach) continue
        const w = 1 - Math.abs(d) / (1 + reach)
        r += input[4*j]*w
        g += input[4*j+1]*w
        b += input[4*j+2]*w
        a += input[4*j+3]*w
        total += w
      }
      output[4*i] = r/total
      output[4*i+1] = g/total
      output[4*i+2] = b/total
      output[4*i+3] = a/total
    }
  }
  await axis(result, scratch, 1, width)
  await axis(scratch, result, width, height)
  return Buffer.from(result.buffer)
}

/** Match native display mapping, then premultiply the display RGB for Electron. */
function focusBitmap(bytes, display) {
  const bitmap = Buffer.alloc(bytes.length / 4)
  const gain = Math.pow(2, display.exposureEV)
  for (let i = 0; i < bitmap.length; i += 4) {
    const a = bytes.readFloatLE(4*i + 12)
    if (!a) continue
    bitmap[i+3] = Math.round(a*255)
    for (let c = 0; c < 3; c++) {
      let v = Math.max(0, bytes.readFloatLE(4*i + 4*c) * gain / a)
      if (display.toneMap === 'reinhard') v /= 1 + v
      const srgb = v <= .0031308 ? 12.92*v : 1.055*Math.pow(v, 1/2.4)-.055
      bitmap[i+2-c] = Math.round(Math.min(1, srgb)*bitmap[i+3])
    }
  }
  return bitmap
}

module.exports = { refocus, focusBitmap }
