'use client'

import { useEffect, useMemo, useState, type PointerEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ChronoScene, Layer } from '@/lib/types'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { OverrideMap } from '@/lib/evaluator'
import { supportsPivotLink } from '@/lib/rig2d/frame'
import { CanvasSelectionEligibility } from '@/lib/selection/CanvasSelectionEligibility'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import type { BoneChainOptions } from '@/lib/rig2d/boneChain'
import { SkinWeightHeatmap, type SkinHeatPoint } from '../skin2d/SkinWeightOverlay'

export type BoneDraftChoice = Pick<BoneChainOptions, 'joints' | 'bindMeshId' | 'ik'>

/** Draw one skeletal segment in CSS pixels so its joint remains selectable at
 * different canvas zoom levels. The caller supplies world-to-screen scaling. */
function BoneGlyph({ a, b, active, dashed }: { a: Vec2; b: Vec2; active?: boolean; dashed?: boolean }) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y), shoulder = Math.min(14, distance / 3)
  const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI
  return <g transform={`translate(${a.x} ${a.y}) rotate(${angle})`} stroke={active ? '#fdb86e' : '#93c5fd'} strokeWidth="1.5">
    <path d={`M 0 0 L ${shoulder} -5 L ${distance} 0 L ${shoulder} 5 Z`} fill={active ? '#823a18' : '#172b45'} strokeDasharray={dashed ? '4 3' : undefined} />
    <circle r="3" fill="#172435" />
  </g>
}

/** Render non-output rig controls at their evaluated layer-local pivots. The
 * visible SVG control delegates selection and transform to the host. */
export function BoneViewportOverlay({ scene, timeMs, overrides, zoom, selected, onPick }: {
  scene: ChronoScene; timeMs: number; overrides: OverrideMap; zoom: number
  selected: ReadonlySet<string>; onPick?: (id: string, event: PointerEvent) => void
}) {
  const bones = scene.layers.filter(layer => layer.bone2d)
  if (!bones.length) return null
  const eligible = new CanvasSelectionEligibility(scene.layers, timeMs, overrides)
  const matrixFor = createLayerWorldMatrixResolver(scene, timeMs, overrides)
  const position = (layer: Layer, point: Vec2) => {
    const p = matrixFor(layer).applyToPoint(point)
    return { x: p.x * zoom, y: p.y * zoom }
  }
  return <svg aria-label="2D bones" className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible">
    {bones.filter(layer => eligible.accepts(layer)).map(layer => {
      const kind = layer.bone2d!, origin = { x: layer.transform.anchorX, y: layer.transform.anchorY }
      const a = position(layer, origin), active = selected.has(layer.id)
      return <g key={layer.id} data-bone-layer={layer.id} data-bone-kind={kind.kind} aria-label={layer.name} onPointerDown={onPick ? event => onPick(layer.id, event) : undefined}
        style={{ pointerEvents: onPick ? 'visiblePainted' : undefined, cursor: onPick ? 'move' : undefined }}>
        <title>{layer.name}</title>
        {kind.kind === 'segment' ? <BoneGlyph a={a} b={position(layer, { x: origin.x + kind.length, y: origin.y })} active={active} />
          : <g transform={`translate(${a.x} ${a.y})`} fill="#153548" stroke={active ? '#fdb86e' : '#6ee7ef'} strokeWidth="1.5">
            <path d="M0 -7 L7 0 L0 7 L-7 0 Z" /><path d="M-3 0h6 M0 -3v6" />
          </g>}
      </g>
    })}
  </svg>
}

const fieldClass = 'rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-gray-100'
const buttonClass = 'rounded border border-gray-600 px-3 py-1.5 text-xs focus-visible:outline-orange-300 disabled:opacity-40'

/** Temporary drawing surface. Pointer clicks append joints, while Commit
 * supplies the complete staged recipe. Escape, Cancel and mode unmount discard
 * the draft. Preview points are composition px and never enter Undo or raster. */
export function BoneDrawingViewport({ scene, initialMeshId, canvasRef, viewportRef, zoom, snap, onPreviewWeights, onCommit, onCancel }: {
  scene: ChronoScene; initialMeshId?: string; canvasRef: RefObject<HTMLCanvasElement>; viewportRef: RefObject<HTMLDivElement>; zoom: number
  snap?: (point: Vec2) => Vec2; onCommit: (choice: BoneDraftChoice) => void; onCancel: () => void
  onPreviewWeights: (choice: BoneDraftChoice) => readonly SkinHeatPoint[]
}) {
  const [joints, setJoints] = useState<Vec2[]>([])
  const [hover, setHover] = useState<Vec2 | null>(null)
  const [meshId, setMeshId] = useState(initialMeshId ?? '')
  const [targetId, setTargetId] = useState('')
  const [pair, setPair] = useState(0)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<readonly SkinHeatPoint[] | null>(null)
  const heat = useMemo(() => preview?.map(point => ({ ...point, x: point.x * zoom, y: point.y * zoom })), [preview, zoom])
  const parentId = scene.layers.find(layer => layer.id === meshId)?.parentId
  const meshes = scene.layers.filter(layer => layer.type === 'mesh2d' && layer.mesh2d && !layer.mesh2d.skin &&
    !layer.mesh2d.deformation && supportsPivotLink(layer) && !layer.locked && !layer.frozen)
  const targets = scene.layers.filter(layer => layer.id !== meshId && layer.parentId === parentId &&
    supportsPivotLink(layer) && !layer.hidden && !layer.frozen)
  const meshValid = !meshId || meshes.some(layer => layer.id === meshId)
  const pairValid = pair >= 0 && pair + 2 < joints.length
  const apply = (mode: 'preview' | 'commit') => {
    if (joints.length < 2 || !meshValid) return
    try {
      const choice = { joints, bindMeshId: meshId || undefined,
        ik: pairValid ? { upperIndex: pair, targetId: targetId || undefined } : undefined }
      if (mode === 'preview') { setPreview(onPreviewWeights(choice)); setError('') }
      else onCommit(choice)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      onCancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [onCancel])
  const pointer = (event: PointerEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect?.width || !rect.height) return
    const point = { x: (event.clientX - rect.left) * scene.composition.width / rect.width,
      y: (event.clientY - rect.top) * scene.composition.height / rect.height }
    return snap?.(point) ?? point
  }
  const scaled = (point: Vec2) => ({ x: point.x * zoom, y: point.y * zoom })
  const last = joints.at(-1)
  return <>
    <svg aria-label="Bone chain preview" className="pointer-events-none absolute inset-0 z-40 h-full w-full overflow-visible">
      {heat && <g aria-label="Initial weights"><SkinWeightHeatmap points={heat} /></g>}
      {joints.slice(1).map((point, index) => <BoneGlyph key={index} a={scaled(joints[index])} b={scaled(point)}
        active={pairValid && (index === pair || index === pair + 1)} />)}
      {last && <circle cx={last.x * zoom} cy={last.y * zoom} r="4" fill="#172435" stroke="#fdb86e" />}
      {last && hover && <BoneGlyph a={scaled(last)} b={scaled(hover)} dashed />}
    </svg>
    {viewportRef.current && createPortal(<div aria-label="Draw bone chain" data-bone-draw-surface
      className="absolute inset-0 z-50 cursor-crosshair touch-none"
      onPointerMove={event => setHover(pointer(event) ?? null)} onPointerLeave={() => setHover(null)}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const point = pointer(event)
        if (!point) return
        if (last && Math.hypot(last.x - point.x, last.y - point.y) <= 1e-8) {
          setError('Place the next joint at a distinct point.')
          return
        }
        if (joints.length >= 257) { setError('A chain supports up to 256 segments.'); return }
        setJoints(previous => [...previous, point])
        setPreview(null)
        setError('')
      }} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); onCancel() }}>
      <section aria-label="Bone chain setup" className="absolute left-1/2 top-2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 cursor-default flex-wrap items-end gap-2 rounded border border-gray-600 bg-gray-950 p-2 text-xs text-gray-100"
        onPointerMove={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
        <p role="status" className="w-full">{joints.length ? `${joints.length - 1} segments · Click the next joint or create the chain.` : 'Click the root joint to start drawing.'}</p>
        <label className="grid gap-1">Bind mesh
          <SelectControl aria-label="Bind mesh" className={fieldClass} value={meshId} onChange={event => { setMeshId(event.target.value); setTargetId(''); setPreview(null) }}>
            <option value="">None</option>{meshes.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
          </SelectControl>
        </label>
        {joints.length > 2 && <label className="grid gap-1">IK pair
          <SelectControl aria-label="IK pair" className={fieldClass} value={pair} onChange={event => setPair(Number(event.target.value))}>
            <option value={-1}>None · FK chain</option>
            {joints.slice(2).map((_, index) => <option value={index} key={index}>Bone {index + 1} → {index + 2}</option>)}
          </SelectControl>
        </label>}
        {pairValid && <label className="grid gap-1">IK target
          <SelectControl aria-label="IK target" className={fieldClass} value={targetId} onChange={event => setTargetId(event.target.value)}>
            <option value="">Create at drawn tip</option>{targets.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
          </SelectControl>
        </label>}
        {meshId && <button type="button" className={buttonClass} aria-pressed={!!preview} disabled={joints.length < 2 || !meshValid}
          title="Preview Bone 1 weights. Blue is low and red is high." onClick={() => preview ? setPreview(null) : apply('preview')}>Preview weights</button>}
        <button type="button" className={buttonClass + ' bg-blue-700'} disabled={joints.length < 2 || !meshValid} onClick={() => apply('commit')}>Create bone chain</button>
        <button type="button" className={buttonClass} onClick={onCancel}>Cancel</button>
        {error && <p role="alert" className="w-full text-amber-200">{error}</p>}
      </section>
    </div>, viewportRef.current)}
  </>
}
