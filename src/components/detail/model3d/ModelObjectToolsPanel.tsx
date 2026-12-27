'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import type { ConstructionPlane } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { modelObjectArrayCountLimit, type ModelObjectArrayPlan } from '@/lib/model3d/modeling/object-tools/modelObjectArray'
import { defaultModelObjectMirror, type prepareModelObjectMirror } from '@/lib/model3d/modeling/object-tools/modelObjectMirror'
import { modelArrayToolDefaults, type ModelArrayTool } from './ModelObjectArrayTool'
import { useModelLineClone } from './useModelLineClone'

export type ModelObjectTool = ModelArrayTool | 'mirror' | 'clone'
export const modelObjectToolLabels: Record<ModelObjectTool, string> = {
  clone: 'Clone options', array: 'Object Array', line: 'Line Clone', mirror: 'Object Mirror',
}

/** Keep pending object tools and preview data with the scene workspace.
 * Dock and native views can remount in their own documents while borrowing
 * the same pending values and preview lease. */
export function useModelObjectTools(data: Model3DData, scope: string) {
  const [tool, setTool] = useState<ModelObjectTool>()
  const [basis, setBasis] = useState<{ data: Model3DData; scope: string }>()
  const [arraySettings, setArraySettings] = useState(() => modelArrayToolDefaults('array', modelObjectArrayCountLimit(data, 1)))
  const [mirrorSettings, setMirrorSettings] = useState(defaultModelObjectMirror)
  const [linePlane, setLinePlane] = useState<ConstructionPlane>('xz')
  const [arrayPreview, setArrayPreview] = useState<ModelObjectArrayPlan>()
  const [mirrorPreview, setMirrorPreview] = useState<ReturnType<typeof prepareModelObjectMirror>>()
  const line = useModelLineClone(data, scope)
  const { cancel } = line
  const close = useCallback(() => {
    cancel()
    setTool(undefined)
    setBasis(undefined)
    setArrayPreview(undefined)
    setMirrorPreview(undefined)
  }, [cancel])
  useEffect(() => {
    if (basis && (basis.data !== data || basis.scope !== scope)) close()
  }, [basis, data, scope, close])
  /** Replace the active tool, clearing its old guide and pointer capture. */
  const open = (next: ModelObjectTool, objectCount: number) => {
    cancel()
    if (next !== tool) {
      if (next === 'mirror') setMirrorSettings(defaultModelObjectMirror)
      else if(next!=='clone') setArraySettings(modelArrayToolDefaults(next, modelObjectArrayCountLimit(data, objectCount)))
      setLinePlane('xz')
      setArrayPreview(undefined)
      setMirrorPreview(undefined)
    }
    setBasis(next==='clone'?undefined:{ data, scope })
    setTool(next)
  }
  return { tool, open, close, line, linePlane, setLinePlane, arraySettings, setArraySettings, mirrorSettings, setMirrorSettings,
    arrayPreview, setArrayPreview, mirrorPreview, setMirrorPreview }
}
