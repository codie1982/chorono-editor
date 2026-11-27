export const MAX_MATERIAL_NODES = 16

export type MaterialNode = { id: string; enabled: boolean; mix: number } & (
  | { kind: 'surface'; color: string; roughness: number; metalness: number }
  | { kind: 'color'; color: string }
  | { kind: 'roughness'; roughness: number }
  | { kind: 'metalness'; metalness: number }
)

interface SurfaceFactors { color: string; roughness: number; metalness: number }

/** Validate the portable ordered nodes before source publication and rendering.
 * IDs are unique within a material and normalized scalars are in [0, 1]. */
export function validMaterialStack(stack: unknown): stack is readonly MaterialNode[] {
  const factor = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
  const color = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  if (!Array.isArray(stack) || stack.length > MAX_MATERIAL_NODES) return false
  const ids = new Set<string>()
  for (const node of stack) {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/i.test(node.id) || ids.has(node.id)
      || typeof node.enabled !== 'boolean' || !factor(node.mix)) return false
    ids.add(node.id)
    switch (node.kind) {
      case 'surface': if (!color(node.color) || !factor(node.roughness) || !factor(node.metalness)) return false; break
      case 'color': if (!color(node.color)) return false; break
      case 'roughness': if (!factor(node.roughness)) return false; break
      case 'metalness': if (!factor(node.metalness)) return false; break
      default: return false
    }
  }
  return true
}

/** Evaluate source to output in list order. Values start with the current PBR
 * base, including sampled base animation. Bypassed nodes have no effect. Base
 * color is mixed in linear sRGB and encoded once into the existing 8-bit sRGB
 * color contract. Texture references and other PBR attributes pass through. */
export function evaluateMaterialStack(surface: SurfaceFactors & { stack?: readonly MaterialNode[] }): SurfaceFactors {
  if (!surface.stack?.some(node => node.enabled && node.mix > 0)) return surface
  let { roughness, metalness } = surface
  let color: number[] | undefined
  for (const node of surface.stack) {
    if (!node.enabled || node.mix === 0) continue
    const mix = (a: number, b: number) => a + (b - a) * node.mix
    if ('color' in node) {
      const target = linearRgb(node.color)
      color = (color ?? linearRgb(surface.color)).map((channel, i) => mix(channel, target[i]))
    }
    if ('roughness' in node) roughness = mix(roughness, node.roughness)
    if ('metalness' in node) metalness = mix(metalness, node.metalness)
  }
  return { roughness, metalness, color: color ? `#${color.map(encodeChannel).join('')}` : surface.color }
}

/** Decode the three 8-bit sRGB channels using the sRGB transfer curve. */
function linearRgb(hex: string): number[] {
  return [1, 3, 5].map(offset => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4
  })
}

/** Encode one unit linear RGB component to the nearest sRGB byte. */
function encodeChannel(linear: number): string {
  const srgb = linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055
  return Math.max(0, Math.min(255, Math.round(255 * srgb))).toString(16).padStart(2, '0')
}
