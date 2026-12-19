import type { Layer } from '@/lib/types'

const palette = ['#3B82F6', '#E45756', '#11A683', '#F59E0B', '#8B5CF6', '#DB5298', '#089DB8', '#ED7138']

/** Color a fresh interactive factory template once. Never pass authored layers,
 * duplicates or imported styles. Only successful commits advance the caller's
 * previous color. The random source must return a sample in [0, 1). */
export function automaticFill(layer: Layer, previous?: string, random = Math.random): Layer {
  const fill = layer.style?.fill, kind = layer.shapeKind ?? layer.shape
  if (layer.type !== 'shape' || fill?.type !== 'solid' || kind === 'line' || kind === 'arrow') return layer
  const choices = palette.filter(color => color !== previous?.toUpperCase())
  const color = choices[Math.floor(random() * choices.length)]
  return { ...layer, style: { ...layer.style, fill: { ...fill, color } } }
}
