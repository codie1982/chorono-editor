import { fontAssetService, fontCatalog, fontFamilyList } from '../asset/fonts'
import type { ChronoScene, Layer } from '../types'
import { editorOutlineFonts } from './fonts'
import { DEFAULT_FONT_URL, validateOutlineInput } from './GlyphOutlineExtractor'
import { assertTextOutlineSource, makeTextOutlineCommand } from './textOutlineCommand'
import { textOutlineGeometry } from './textOutlineGeometry'

/** Prepare one in-place edit. Measurement borrows a registered project font
 * through completion of outline extraction. A system face supplies metrics
 * but no bytes. Only use bundled glyphs with explicit fallback consent.
 * Returns null on user cancellation. Abort, missing glyphs and invalid
 * geometry reject without changing source or history. */
export async function prepareTextOutline(scene: ChronoScene, layer: Layer, signal: AbortSignal,
  allowBundledFont: (family: string) => boolean) {
  assertTextOutlineSource(scene, layer)
  const text = layer.text, family = text.fontFamily || 'sans-serif'
  validateOutlineInput(text.value, text.fontSize)
  const primary = fontFamilyList(family)[0]
  const asset = primary && fontCatalog(scene.assets).find(primary.css)[0]?.asset
  if (!asset && !allowBundledFont(family)) return null
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) throw new Error('Text measurement is unavailable.')
  const lease = asset ? await fontAssetService.acquire(asset, { signal }) : undefined
  try {
    const face = lease ? JSON.stringify(lease.value.alias) : family
    ctx.font = `${text.fontStyle ?? 'normal'} ${text.fontWeight ?? 'normal'} ${text.fontSize}px ${face}`
    ctx.textBaseline = 'top'
    const data = await editorOutlineFonts.withFont(asset?.url ?? DEFAULT_FONT_URL, font =>
      textOutlineGeometry(font, text, (run, align) => {
        ctx.textAlign = align
        return ctx.measureText(run)
      }), { signal })
    if (!data) throw new Error('No drawable glyphs to convert.')
    return makeTextOutlineCommand(scene, layer, data)
  } finally { lease?.release() }
}
