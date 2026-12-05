'use client'

import { useMemo } from 'react'
import { MESH_EDIT_LEVELS, meshSelectionVertexIds, type MeshSelectionSummary } from '@/components/canvas/mesh2d/meshEditSelection'
import { PivotLinkControls } from '@/components/PropertiesPanel/PivotLinkControls'
import { MeshSkinPanel } from '@/components/skin2d/MeshSkinPanel'
import type { SkinPaintSettings } from '@/components/skin2d/SkinPaintSettings'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { OverrideMap } from '@/lib/evaluator'
import type { MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import type { IKDiagnostics } from '@/lib/rig2d/diagnostics'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PivotPicking } from './usePivotPicking'

const sections = [
  { id: 'bones', label: 'Bones' }, { id: 'skin', label: 'Skin' },
  { id: 'weights', label: 'Weights' }, { id: 'pose', label: 'Pose' },
] as const

export type RigSection = typeof sections[number]['id']

interface RigPanelProps {
  section: RigSection
  onSectionChange: (section: RigSection) => void
  onDone: () => void
  boneTools?: {
    active: boolean
    disabled: boolean
    canAddIK: boolean
    error: string
    onToggle: () => void
    onAddIK: () => void
  }
  layer: Layer | null
  scene: ChronoScene
  getScene: () => ChronoScene
  dispatch: (command: EditorCommand) => void
  timeMs: number
  overrides: OverrideMap
  picking: PivotPicking
  diagnostics: IKDiagnostics
  readOnly: boolean
  flatView: boolean
  selection: MeshSelectionSummary | null
  selectionMode?: MeshComponentMode
  onSelectMode: (mode: MeshComponentMode) => void
  paint: SkinPaintSettings | null
  onPaint: (settings: SkinPaintSettings | null) => void
}

/** Places the existing rig authoring controls beside the 2D canvas. The host
 * owns selection and input modes. Source changes go through the same commands
 * as the legacy controls and share the displayed frame with the viewport. */
export function RigPanel({ section, onSectionChange, onDone, boneTools, layer, scene, getScene, dispatch, timeMs, overrides,
  picking, diagnostics, readOnly, flatView, selection, selectionMode, onSelectMode, paint, onPaint }: RigPanelProps) {
  const showMesh = section === 'skin' || section === 'weights'
  const weights = section === 'weights'
  const vertexIds = useMemo(() => weights && layer ? meshSelectionVertexIds(layer, selection) : [], [weights, layer, selection])
  const selectionDisabled = readOnly || !flatView || !!(layer?.locked || layer?.hidden || layer?.frozen || layer?.instanceOf)

  return <section aria-label="2D Rig" data-panel="rig" className="flex h-full min-h-0 flex-col bg-gray-900 text-xs text-gray-200">
    <header className="flex items-center justify-between gap-2 border-b border-gray-700 px-3 py-2">
      <span className="truncate font-semibold">{layer?.name ?? '2D Rig'}</span>
      <button type="button" className="shrink-0 rounded border border-gray-600 px-2 py-1 hover:border-blue-400 focus-visible:outline-blue-400" onClick={onDone}>Done</button>
    </header>
    <div role="group" aria-label="Rig section" className="grid grid-cols-4 gap-1 border-b border-gray-700 p-2">
      {sections.map(item => <button key={item.id} type="button" aria-pressed={section === item.id}
        className={`min-h-9 rounded px-1 focus-visible:outline-blue-400 ${section === item.id ? 'bg-blue-700 text-white' : 'bg-gray-800 hover:bg-gray-700'}`}
        onClick={() => onSectionChange(item.id)}>{item.label}</button>)}
    </div>
    <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
      {section === 'bones' && boneTools && <section aria-label="Bone creation" className="space-y-2 border-b border-gray-700 pb-3">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={boneTools.active} disabled={boneTools.disabled} onClick={boneTools.onToggle}
            className="min-h-9 rounded bg-blue-700 px-2 text-white focus-visible:outline-blue-400 aria-pressed:ring-2 aria-pressed:ring-blue-300 disabled:opacity-50">Add Bone</button>
          <button type="button" disabled={boneTools.disabled || boneTools.active || !boneTools.canAddIK} onClick={boneTools.onAddIK}
            className="min-h-9 rounded border border-gray-600 bg-gray-800 px-2 focus-visible:outline-blue-400 disabled:opacity-50">Add IK</button>
        </div>
        {!flatView && <p className="text-gray-400">Switch Canvas to Flat to draw bones.</p>}
        {flatView && !boneTools.active && <p className="text-gray-400">Shift-click two connected bones to add an IK target.</p>}
        {boneTools.error && <p role="alert" className="rounded border border-red-800 p-2 text-red-200">{boneTools.error}</p>}
      </section>}
      {showMesh ? layer?.mesh2d ? <>
        {weights && layer.mesh2d.skin && <>
          <div role="group" aria-label="Weight selection mode" className="grid grid-cols-3 gap-1">
            {MESH_EDIT_LEVELS.map(({ mode, label, key }) => <button key={mode} type="button" disabled={selectionDisabled}
              aria-pressed={selectionMode === mode && !paint?.active} aria-keyshortcuts={key}
              className="min-h-9 rounded border border-gray-600 bg-gray-800 px-1 aria-pressed:border-blue-400 aria-pressed:bg-blue-900 disabled:opacity-50"
              onClick={() => onSelectMode(mode)}>{label} <kbd className="text-gray-400">{key}</kbd></button>)}
          </div>
          {!flatView && <p className="text-gray-400">Switch Canvas to Flat to select or paint weights.</p>}
        </>}
        <MeshSkinPanel key={layer.id} section={section} layer={layer} scene={scene} getScene={getScene} dispatch={dispatch}
          timeMs={timeMs} overrides={overrides} vertexIds={vertexIds} readOnly={readOnly || !!layer.hidden}
          paint={paint} onPaint={flatView ? onPaint : undefined} />
      </> : <p className="text-gray-400">Select one 2D Mesh in the canvas or scene tree.</p>
        : layer ? <PivotLinkControls key={layer.id} section={section} layer={layer} scene={scene} picking={picking} diagnostics={diagnostics} />
          : <p className="text-gray-400">Select one layer in the canvas or scene tree to edit its rig.</p>}
    </div>
  </section>
}
