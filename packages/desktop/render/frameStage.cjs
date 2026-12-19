const {mkdtemp, rm, writeFile} = require('node:fs/promises')
const {join} = require('node:path')
const {MAX_OUTPUT_BYTES} = require('./passes.cjs')

/** Own one private, zero-based sequence on the supplied volume. Only the main
 * process chooses paths. Both desktop export surfaces serialize put and finish
 * through the existing delivery slot and call dispose after outstanding IO.
 * The consumer borrows files until its promise settles. */
async function stageFrames(parent, vendor, {width, height, frameCount}, signal, consume) {
  signal.throwIfAborted()
  const directory = await mkdtemp(join(parent, '.chorono-composition-'))
  const frame = index => join(directory, vendor.frameName(index))
  let count = 0
  let bytes = 0
  let cleanup
  return {
    async put(index, png) {
      signal.throwIfAborted()
      if (index !== count || index >= frameCount || !(png instanceof Uint8Array) || png.byteLength > 32 * 1024 ** 2 ||
        bytes + png.byteLength > MAX_OUTPUT_BYTES) throw new Error('Expected the next PNG frame within the export budget.')
      vendor.checkPNG(Buffer.from(png.buffer, png.byteOffset, png.byteLength), width, height)
      await writeFile(frame(index), png, { signal, flag: 'wx' })
      bytes += png.byteLength
      count++
    },
    async finish() {
      signal.throwIfAborted()
      if (count !== frameCount) throw new Error('The composition is missing frames.')
      return consume({directory,frame})
    },
    dispose: () => cleanup ??= rm(directory, {recursive: true, force: true}),
  }
}
module.exports = {stageFrames}
