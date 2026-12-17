import { gradientChannel } from '../../paint/gradientChannels'
import { isFollowPathOffset } from '../../path/followPathOffsets'
import type { Layer } from '../../types'

/** Borrow an own-property value from serializable source; no creation, cloning
 * or mutation. Omitted X/Y offsets read as zero on bound followers. Other
 * missing leaves and empty intermediate segments return undefined.
 * An absent path or unsafe segment throws. Script adapters may detach the
 * result at their transport boundary. */
export function readPropertyPath(value: unknown, path: string): unknown {
  if (typeof path !== 'string' || !path.length) throw new Error('A property path is required.')
  if (value && path.includes('.gradient.')) {
    const sample = gradientChannel(value as Layer, path)
    if (sample) return sample.value
  }
  const keys = path.split('.')
  for (const key of keys) if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error(`Unsafe property: ${key}`)
  let current = value
  for (const key of keys) {
    if (!key || !current || typeof current !== 'object') return undefined
    const source = current as Record<string, unknown>
    current = Object.hasOwn(source, key) ? source[key] : undefined
    if (current === undefined && key !== 'followPath' && isFollowPathOffset(path) &&
      Object.hasOwn(source, 'pathLayerId') && source.pathLayerId) return 0
  }
  return current
}
