'use client'

import { useLayoutEffect, useRef } from 'react'
import { isMaterialTextureSample, type MaterialTextureInput, type MaterialTextureSample } from '@/lib/model3d/material/evaluateMaterialTextureGraph'
import { applyMaterialImageMask, blendMaterialImagePixels, fillMaterialImageChannel, type MaterialImagePixels } from '@/lib/model3d/material/materialImageBlend'
import { drawTextureStackAtlas } from '@/lib/model3d/texture/drawTextureStackAtlas'
import { textureStackAtlasLayout } from '@/lib/model3d/texture/textureStackAtlas'
import type { ModelTextureStackBinding } from '@/lib/model3d/texture/modelTextureStackBinding'
import { rasterizeMaterialPattern } from '@/lib/model3d/material/materialPattern'
import type { Model3DResource } from '@/lib/model3d/types'
import styles from './ModelMaterialNodes.module.css'

/** Draw a recipe over one UV tile at thumbnail size, borrowing any embedded images. */
export function MaterialGraphTexturePreview({ index, texture, draw, stack }: {
  index?: number; texture?: MaterialTextureSample; draw?: Model3DResource['drawTexturePreview']; stack?: ModelTextureStackBinding
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const { width, height } = ctx.canvas
    ctx.clearRect(0, 0, width, height)
    if (!texture) {
      if (index !== undefined) draw?.(ctx, index, width, height)
      return
    }
    const cache = new Map<MaterialTextureSample, Uint8ClampedArray>()
    const inputPixels = (sample: MaterialTextureInput): MaterialImagePixels => isMaterialTextureSample(sample) ? pixels(sample) : sample
    const pixels = (sample: MaterialTextureSample): Uint8ClampedArray => {
      const existing = cache.get(sample)
      if (existing) return existing
      const image = ctx.createImageData(width, height)
      if ('operation' in sample) {
        if (sample.operation === 'mask') {
          image.data.set(pixels(sample.color))
          applyMaterialImageMask(image.data, pixels(sample.coverage))
        } else blendMaterialImagePixels(image.data, inputPixels(sample.first), inputPixels(sample.second), sample.amount, sample.operation)
      } else if ('pattern' in sample) {
        rasterizeMaterialPattern(sample, image.data, width, height)
      } else if ('layerStack' in sample) {
        if (stack) {
          try {
            const layout = textureStackAtlasLayout(stack.tiles, Math.max(512, width), Math.max(512, height))
            const canvas = drawTextureStackAtlas(stack, sample.layerStack, layout)
            ctx.clearRect(0, 0, width, height)
            ctx.drawImage(canvas, 0, 0, width, height)
            image.data.set(ctx.getImageData(0, 0, width, height).data)
          } catch { /* The material viewport and export report own sampling diagnostics. */ }
        }
      } else {
        ctx.clearRect(0, 0, width, height)
        draw?.(ctx, sample.image, width, height)
        image.data.set(ctx.getImageData(0, 0, width, height).data)
        if (sample.channel) fillMaterialImageChannel(image.data, 'rgba'.indexOf(sample.channel))
        if (sample.normal?.convention === 'directx')
          for (let i = 1; i < image.data.length; i += 4) image.data[i] = 255 - image.data[i]
      }
      cache.set(sample, image.data)
      return image.data
    }
    const image = ctx.createImageData(width, height)
    image.data.set(pixels(texture))
    ctx.putImageData(image, 0, 0)
  }, [index, texture, draw, stack])
  return <canvas ref={ref} width={120} height={56} className={styles.texturePreview} aria-label="Texture preview" />
}
