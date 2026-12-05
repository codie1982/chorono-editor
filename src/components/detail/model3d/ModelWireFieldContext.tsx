'use client'

import { createContext, useContext } from 'react'

interface ModelWireFields {
  readonly available: ReadonlySet<string>
  readonly driven: ReadonlySet<string>
  readonly disabled: boolean
  open(path: string): void
}

export const ModelWireFieldContext = createContext<ModelWireFields | null>(null)

/** The inspected field keeps its ordinary numeric interaction. Available
 * channels can open the scene Wire panel and driven values display read-only. */
export function useModelWireField(path?: string) {
  const fields = useContext(ModelWireFieldContext)
  if (!path || !fields?.available.has(path)) return undefined
  return { driven: fields.driven.has(path), disabled: fields.disabled, open: () => fields.open(path) }
}
