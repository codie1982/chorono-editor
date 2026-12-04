'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { prepareMeshTextureGizmoCommand, type MeshTextureGizmoEdit } from '@/lib/editor/modifiers/meshTextureGizmoCommand'
import type { ViewportKeyframeOptions } from '@/lib/editor/viewportKeyframes'
import { MESH_UV_MAP_TYPE, meshUVMapTransform } from '@/lib/modifiers/mesh/MeshUVMapModifier'
import { modifierStackService, sampleModifierStackForFrame } from '@/lib/modifiers/scene'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { mesh2DTextureSourceDimensions, resolveMesh2DTexturePlacement, resolveMesh2DTextureTransform } from '@/lib/mesh2d'
import { beginMeshTextureGizmoDrag, type MeshTextureHandle } from '@/lib/mesh2d/MeshTextureGizmoDrag'
import type { AnimatableValue, ChronoScene, Layer } from '@/lib/types'
import { EditorPointerSession, type EditorPointerSessionHost, type EditorPointerStart } from '../interactions/EditorPointerSession'

interface Props {
  readonly layer: Layer
  readonly texture?: CanvasImageSource | null
  readonly uvModifierId?: string
  readonly overrides?: ReadonlyMap<string, AnimatableValue>
  readonly timeMs?: number
  readonly keyframing?: ViewportKeyframeOptions
  readonly onWarning?: (message: string | null) => void
  readonly onExitUV?: () => void
  readonly onPreviewDraft?: (values?: ReadonlyMap<string, AnimatableValue>) => void
  readonly onCommitDraft?: (values: ReadonlyMap<string, AnimatableValue>) => void
  readonly worldMatrix: Matrix2D
  readonly zoom: number
  readonly canvasRef: RefObject<HTMLCanvasElement>
  readonly editor: EditorStateReturn
}

interface TexturePreview extends MeshTextureGizmoEdit { scene: ChronoScene }

/** Use the native editor transaction, including pointer-up resampling and
 * source/document validation, for one texture manipulation. */
class TexturePlacementSession extends EditorPointerSession<TexturePreview> {
  constructor(start: { startClientX: number; startClientY: number }, host: EditorPointerSessionHost<TexturePreview>, pointer: EditorPointerStart) {
    super({ ...start, allowClick: true }, host, pointer)
  }
}

/** Draw an evaluated UV row or the legacy image placement. The existing
 * numeric fields are keyboard alternatives for every drag operation. */
export function Mesh2DTextureOverlay({ layer, texture, uvModifierId, overrides, timeMs, keyframing,
  worldMatrix, zoom, canvasRef, editor, onWarning, onExitUV, onPreviewDraft, onCommitDraft }: Props) {
  const session = useRef<TexturePlacementSession>()
  const gizmoRef = useRef<SVGSVGElement>(null)
  const documentScope = editor.getDocumentSignal()
  const placement = useMemo(() => {
    if (!layer.mesh2d) return null
    try {
      const stack = layer.modifierStack
      if (uvModifierId && stack) {
        const resolved = overrides ? sampleModifierStackForFrame(layer, stack, overrides) : stack
        const index = resolved.modifiers.findIndex(record => record.id === uvModifierId)
        const modifier = resolved.modifiers[index]
        if (!modifier?.enabled || modifier.type !== MESH_UV_MAP_TYPE) return null
        const input = modifierStackService.evaluator.execute(resolved, { layerId: layer.id }, index)
        if (input.kind !== 'mesh2d') return null
        const transform = meshUVMapTransform(modifier.settings)
        const bounds = resolveMesh2DTexturePlacement(input.mesh.geometry, 1, 1, transform)
        return bounds && { ...bounds, transform }
      }
      const dimensions = texture && mesh2DTextureSourceDimensions(texture)
      if (uvModifierId || !dimensions) return null
      const transform = resolveMesh2DTextureTransform(layer.mesh2d.appearance?.textureTransform)
      const bounds = resolveMesh2DTexturePlacement(layer.mesh2d.geometry, dimensions.width, dimensions.height, transform)
      return bounds && { ...bounds, transform }
    } catch { return null }
  }, [layer, overrides, texture, uvModifierId])
  useEffect(() => () => session.current?.cancel(false, 'uv-scope-ended'), [documentScope, layer.id, uvModifierId, timeMs])

  if (!placement || layer.locked || layer.frozen || layer.hidden || layer.instanceOf) return null
  const toScreen = (point: Vec2) => {
    const world = worldMatrix.applyToPoint(point)
    return { x: world.x * zoom, y: world.y * zoom }
  }
  const corners = placement.corners.map(toScreen)
  const pivot = toScreen(placement.pivot)
  const top = midpoint(corners[0], corners[1])
  const bottom = midpoint(corners[3], corners[2])
  const dx = top.x - bottom.x, dy = top.y - bottom.y, length = Math.hypot(dx, dy)
  const rotation = length > 1e-6 ? { x: top.x + dx / length * 28, y: top.y + dy / length * 28 } : { x: top.x, y: top.y - 28 }
  const { pivotU, pivotV } = placement.transform
  const sides = [
    { handle: 'scaleX', point: midpoint(corners[3], corners[0]), visible: pivotU > 1e-6 },
    { handle: 'scaleX', point: midpoint(corners[1], corners[2]), visible: pivotU < 1 - 1e-6 },
    { handle: 'scaleY', point: top, visible: pivotV > 1e-6 },
    { handle: 'scaleY', point: bottom, visible: pivotV < 1 - 1e-6 },
  ] as const

  const begin = (handle: MeshTextureHandle) => (event: ReactPointerEvent<SVGElement>) => {
    const canvas = canvasRef.current
    if (!canvas || event.button !== 0 || editor.isTransactionActive() || Math.abs(worldMatrix.determinant()) < 1e-12) return
    const frame = worldMatrix.invert()
    const pointerToLocal = (sample: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect()
      return frame.applyToPoint({ x: (sample.clientX - rect.left) * canvas.width / rect.width,
        y: (sample.clientY - rect.top) * canvas.height / rect.height })
    }
    const calculate = beginMeshTextureGizmoDrag(handle, pointerToLocal(event), placement.pivot, placement.transform, !uvModifierId)
    if (!calculate) return
    event.preventDefault()
    event.stopPropagation()
    gizmoRef.current?.focus({ preventScroll: true })
    const { clientX, clientY } = event
    let moved = false
    editor.beginTransaction()
    onWarning?.(null)
    try {
      session.current = new TexturePlacementSession({ startClientX: clientX, startClientY: clientY }, {
        eventTarget: canvas.ownerDocument.defaultView ?? window,
        getEditor: () => editor,
        preview: (base, sample) => {
          moved ||= Math.hypot(sample.clientX - clientX, sample.clientY - clientY) >= 2
          if (!moved) return { scene: base }
          const prepared = prepareMeshTextureGizmoCommand(base, layer, uvModifierId, placement.transform, calculate(pointerToLocal(sample)), overrides, keyframing)
          return { ...prepared, scene: prepared.command?.execute(base) ?? base }
        },
        hasChanges: preview => !!preview.command || !!preview.draft,
        show: preview => { onPreviewDraft?.(preview.draft); onWarning?.(preview.warning ?? null) },
        commit: (_, preview) => {
          if (preview.command) editor.commitTransaction(preview.command)
          else editor.cancelTransaction()
          if (preview.draft) onCommitDraft?.(preview.draft)
        },
        clear: () => { session.current = undefined; onPreviewDraft?.() },
        warning: onWarning,
        diagnostics: { owner: 'mesh-uv', details: { layerId: layer.id, modifierId: uvModifierId ?? null, handle } },
      }, event)
    } catch (error) {
      editor.cancelTransaction()
      onWarning?.(error instanceof Error ? error.message : String(error))
    }
  }

  const nudge = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    const vectors: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    if (event.defaultPrevented) return
    if (event.key === 'Escape' && !session.current) {
      event.preventDefault()
      event.stopPropagation()
      onExitUV?.()
      return
    }
    const vector = vectors[event.key]
    if (!vector || editor.isTransactionActive()) return
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    const { transform } = placement
    try {
      const result = prepareMeshTextureGizmoCommand(editor.getScene(), layer, uvModifierId, transform,
        { offsetX: transform.offsetX + vector[0] * step, offsetY: transform.offsetY + vector[1] * step }, overrides, keyframing)
      if (result.command) editor.dispatchCommand(result.command)
      if (result.draft) onCommitDraft?.(result.draft)
      onWarning?.(result.warning ?? null)
    } catch (cause) { onWarning?.(cause instanceof Error ? cause.message : String(cause)) }
  }

  return <svg ref={gizmoRef} data-viewport-cursor-block="true" tabIndex={0} role="group"
    aria-label={uvModifierId ? 'UV gizmo. Drag to move, side or corner handles to scale, and the exterior handle to rotate. Arrow keys move.'
      : 'Texture placement handles. Drag the image to move it, a corner to scale, or the exterior handle to rotate. Arrow keys move.'}
    onKeyDown={nudge} className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300">
    <line x1={top.x} y1={top.y} x2={rotation.x} y2={rotation.y} className="pointer-events-none stroke-amber-300" strokeWidth="1.5" />
    <polygon points={corners.map(point => `${point.x},${point.y}`).join(' ')} fill="rgba(251,191,36,0.08)" stroke="#FBBF24" strokeWidth="1.5"
      strokeDasharray="5 3" vectorEffect="non-scaling-stroke" className="pointer-events-auto cursor-move"
      aria-label="Move texture" onPointerDown={begin('move')} />
    {uvModifierId && sides.map(({ handle, point, visible }, index) => visible && <g key={index} aria-label={handle === 'scaleX' ? 'Scale texture X' : 'Scale texture Y'}
      className={handle === 'scaleX' ? 'pointer-events-auto cursor-ew-resize' : 'pointer-events-auto cursor-ns-resize'} onPointerDown={begin(handle)}>
      <circle cx={point.x} cy={point.y} r="10" fill="transparent" />
      <circle cx={point.x} cy={point.y} r="4" fill="#111827" stroke="#FBBF24" strokeWidth="1.5" />
    </g>)}
    {corners.map((point, index) => <g key={index} className="pointer-events-auto cursor-nwse-resize" aria-label="Scale texture" onPointerDown={begin('scale')}>
      <circle cx={point.x} cy={point.y} r="12" fill="transparent" />
      <rect x={point.x - 4} y={point.y - 4} width="8" height="8" rx="1.5" fill="#111827" stroke="#FBBF24" strokeWidth="1.5" />
    </g>)}
    <g className="pointer-events-auto cursor-crosshair" aria-label="Rotate texture" onPointerDown={begin('rotate')}>
      <circle cx={rotation.x} cy={rotation.y} r="12" fill="transparent" />
      <circle cx={rotation.x} cy={rotation.y} r="5" fill="#111827" stroke="#FBBF24" strokeWidth="1.5" />
    </g>
    <g className="pointer-events-none" aria-hidden="true">
      <circle cx={pivot.x} cy={pivot.y} r="5" fill="#111827" stroke="#FBBF24" strokeWidth="1.5" />
      <path d={`M${pivot.x - 8} ${pivot.y}H${pivot.x + 8}M${pivot.x} ${pivot.y - 8}V${pivot.y + 8}`} stroke="#FBBF24" strokeWidth="1" />
    </g>
  </svg>
}

/** Midpoint in CSS viewport pixels, including inherited transforms. */
function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
