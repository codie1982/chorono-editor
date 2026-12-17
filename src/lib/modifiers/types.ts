/** Data-only instance. IDs are layer-local and stable across undo/save/clone. */
export interface ModifierRecord {
  readonly id: string
  readonly type: string
  /** Optional display name. The ID and strategy type still own all references. */
  readonly name?: string
  readonly version: 1
  readonly enabled: boolean
  readonly settings: Readonly<Record<string, unknown>>
}
/** Portable ordered recipe. The owning domain defines the source representation.
 * Records contain settings only; runtime instances and buffers never serialize. */
export interface ModifierStackData<TSource> {
  readonly version: 1
  readonly source: TSource
  readonly modifiers: readonly ModifierRecord[]
}
export interface ModifierField {
  readonly key: string
  readonly label: string
  readonly kind: 'number' | 'text' | 'select' | 'boolean' | 'asset' | 'points' | 'segments' | 'contours' | 'objects'
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /** Whole-number input. Bounds still apply independently of the step size. */
  readonly integer?: boolean
  /** Authoring structure, excluded from animated channels. */
  readonly structural?: boolean
  /** Declared default for a scalar setting omitted from older recipe records. */
  readonly animationDefault?: number | boolean | string
  /** Saturate literal input at the field's inclusive UI limits. */
  readonly clampInput?: boolean
  readonly unit?: string
  readonly options?: readonly { value: string; label: string }[]
  readonly assetType?: 'meshDeformation'
}
/** General presentation contract. Categories are supplied by the domain;
 * geometry kind/topology, time, renderer and object ownership do not belong here. */
export interface ModifierDescriptor {
  readonly type: string
  readonly label: string
  readonly description?: string
  readonly category: string
  readonly fields: readonly ModifierField[]
  readonly addable: boolean
}
