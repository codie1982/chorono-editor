import { useEffect, useMemo, useRef, useState } from 'react'
import { DuplicationPreviewBasis } from '@/lib/clone/DuplicationPreviewBasis'
import type { Model3DData } from '@/lib/model3d/types'

/** Keep the pane's Array and Mirror guides on the same committed source
 * snapshot. Object order is significant because index 0 defines local axes.
 * A missing plan, selection change or unmount clears the viewport guide.
 * Each geometry adapter solves its own placements without authoring writes. */
export function useModelDuplicationPreview<Plan>({ data, objectIds, solve, enabled, blocked, onClose, onPreview }: {
  data: Model3DData; objectIds: readonly string[]
  solve(data: Model3DData, ids: readonly string[]): Plan
  enabled: boolean; blocked?: boolean
  onClose(): void; onPreview(plan?: Plan): void
}) {
  const panel = useRef<HTMLElement>(null)
  const scope = JSON.stringify(objectIds)
  const [basis] = useState(() => new DuplicationPreviewBasis({ source: data, scope }))
  const current = basis.isCurrent({ source: data, scope })
  const prepared = useMemo(() => enabled && !blocked
    ? basis.prepare({ source: data, scope }, source => solve(source, JSON.parse(scope) as string[]))
    : { plan: null, error: '' }, [data, scope, enabled, blocked, basis, solve])
  useEffect(() => { panel.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { if (!current || blocked) onClose() }, [current, blocked, onClose])
  useEffect(() => {
    onPreview(prepared.plan ?? undefined)
    return () => onPreview(undefined)
  }, [onPreview, prepared.plan])
  return { panel, prepared }
}
