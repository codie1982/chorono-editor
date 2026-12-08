import { assertUniqueGameSourceRecords, isGameSourceName } from '../sourceValidation'

/** A Game-wide source field with a stable ID and a detached default. */
export type GameDataField = { readonly id: string; readonly name: string } & (
  | { readonly type: 'number'; readonly defaultValue: number }
  | { readonly type: 'boolean'; readonly defaultValue: boolean }
  | { readonly type: 'string'; readonly defaultValue: string }
)

export type GameDataValue = GameDataField['defaultValue']
export type GameDataSnapshot = Readonly<Record<string, GameDataValue>>
export type GameDataOperation = 'set' | 'add'

/** Admit finite primitive operands at the saved and executing boundaries. */
export function isGameDataValue(value: unknown): value is GameDataValue {
  return typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)
    || typeof value === 'string' && value.length <= 2048
}

/** Validate a bounded editable field list before publication. */
export function assertGameDataFields(fields: readonly GameDataField[]): void {
  assertUniqueGameSourceRecords(fields, 64, 'Game Data field')
  const names = new Set<string>()
  for (const field of fields) {
    const name = typeof field.name === 'string' ? field.name.trim() : ''
    if (!isGameSourceName(name) || names.has(name.toLowerCase()) || !isGameDataValue(field.defaultValue)
      || typeof field.defaultValue !== field.type) throw new Error('Game Data requires distinct names and typed, finite defaults.')
    names.add(name.toLowerCase())
  }
}

/** Pin definitions and hold one world's committed values. A level transition
 * seeds its own snapshot, so staging a candidate cannot mutate the old world. */
export class GameDataState {
  private readonly fields: ReadonlyMap<string, GameDataField>
  private values: GameDataSnapshot | undefined

  constructor(fields: readonly GameDataField[] = [], initial?: GameDataSnapshot) {
    assertGameDataFields(fields)
    this.fields = new Map(fields.map(field => [field.id, { ...field }]))
    if (fields.length) this.values = Object.freeze(Object.fromEntries(fields.map(field => {
      const carried = initial && Object.hasOwn(initial, field.id) ? initial[field.id] : undefined
      return [field.id, isGameDataValue(carried) && typeof carried === field.type ? carried : field.defaultValue]
    })))
  }

  /** Resolve a field for a checked graph instruction. */
  field(id: string): GameDataField | undefined { return this.fields.get(id) }

  /** Borrow an immutable snapshot suitable for a committed tick. */
  get snapshot(): GameDataSnapshot | undefined { return this.values }

  /** Check and stage one operation in the caller's invocation buffer. */
  stage(writes: Map<string, GameDataValue>, id: string, operation: GameDataOperation, operand: GameDataValue): GameDataValue {
    const field = this.field(id)
    if (!field || typeof operand !== field.type || operation === 'add' && typeof operand !== 'number') {
      throw new Error(`Incompatible Game Data field ${id}.`)
    }
    const value = operation === 'add' ? Number(writes.get(id) ?? this.values?.[id]) + Number(operand) : operand
    if (!isGameDataValue(value)) throw new Error(`Game Data ${field.name} must remain finite.`)
    writes.set(id, value)
    return value
  }

  /** Publish a successful invocation without mutating any prior tick. */
  commit(writes: ReadonlyMap<string, GameDataValue>): void {
    if (writes.size) this.values = Object.freeze({ ...this.values, ...Object.fromEntries(writes) })
  }
}
