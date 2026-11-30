'use client'

import { useGraphNavigation } from '@/components/graph/useGraphNavigation'
import type { GraphCamera } from '@/components/graph/useGraphNavigation'
export type { GraphCamera as MaterialGraphCamera, GraphRect as MaterialGraphRect } from '@/components/graph/useGraphNavigation'

/** Preserve material graph navigation and diagnostic ownership through the shared graph gesture implementation. */
export function useMaterialGraphNavigation(memory: Map<string, GraphCamera>, key: string) {
  return useGraphNavigation(memory, key, 'model3d.material-graph')
}
