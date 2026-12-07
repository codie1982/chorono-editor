import { assertNativeBones, type NativeBone } from '../modeling/organic/nativeSkinSource'

/** An unbound skeleton in the 3D scene's placement-local metres. Each
 * skeleton owns its bone identities until Bind Skin transfers ownership. */
export interface ModelRigSkeleton {
  readonly id: string
  readonly name: string
  readonly bones: readonly NativeBone[]
}

export interface ModelRigSkeletons {
  readonly version: 1
  readonly skeletons: readonly ModelRigSkeleton[]
}

/** Validate the editor-only portable records before use. Empty collections,
 * duplicate scene IDs and unbounded or invalid hierarchies are rejected. */
export function assertModelRigSkeletons(value: unknown): asserts value is ModelRigSkeletons {
  if (!record(value) || value.version !== 1 || Object.keys(value).some(key => key !== 'version' && key !== 'skeletons')
    || !Array.isArray(value.skeletons) || !value.skeletons.length || value.skeletons.length > 16) {
    throw new Error('Invalid native skeleton collection.')
  }
  const ids = new Set<string>()
  for (const entry of value.skeletons) {
    if (!record(entry) || Object.keys(entry).some(key => key !== 'id' && key !== 'name' && key !== 'bones')
      || typeof entry.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(entry.id) || ids.has(entry.id)
      || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 80) {
      throw new Error('Invalid native skeleton identity.')
    }
    assertNativeBones(entry.bones)
    ids.add(entry.id)
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
