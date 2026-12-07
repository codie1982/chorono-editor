'use client'
import type { KeyCollisionPolicy } from '@/lib/timeline/authoring/keyframeBatch'
import { useMemo, useState, type MutableRefObject } from 'react'
import type { ChronoScene, Timeline, TimelineSettings } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { buildHierarchy } from '@/lib/dope-sheet/hierarchy-builder'
import { flattenDopeSheetRows } from '@/lib/dope-sheet/rows'
import DopeSheetGrid from './DopeSheetGrid'
import type { DopeSheetUIState } from './types'
import type { DopeTimeClipboard } from '@/lib/dope-sheet/timeOperations'
import { useDopeSheetAuthoring, type KeyClipboard } from './useDopeSheetAuthoring'
import { DopeSheetNotes } from './DopeSheetNotes'
import { DopeSheetCommands } from './DopeSheetCommands'

interface Props {
  /** Hard row/key isolation; source scene and edit commands remain complete. */
  layerScope?: ReadonlySet<string> | null
  collisionPolicy?: KeyCollisionPolicy
  onCollisionPolicyChange?: (policy: KeyCollisionPolicy) => void
  scene: ChronoScene
  selectedTimeline: Timeline
  editor: EditorStateReturn
  settings: TimelineSettings
  onSettingsChange(settings: TimelineSettings): void
  selectedLayerId: string | null
  selectedLayerIds?: ReadonlySet<string>
  selectedKfIds: Set<string>
  onToggleExpand: (nodeId: string) => void
  onSelectKeyframes: (kfIds: Set<string>) => void
  onSelectLayer: (id: string | null, additive?: boolean) => void
  currentTimeMs: number
  isPlaying: boolean
  onTimeChange: (ms: number) => void
  uiState: DopeSheetUIState
  keyClipboard?: KeyClipboard
  timeClipboard?: MutableRefObject<DopeTimeClipboard | null>
}

export default function DopeSheetContainer(props: Props) {
  const { scene, selectedTimeline, uiState, selectedLayerId } = props
  const rows = useMemo(() => flattenDopeSheetRows(buildHierarchy(
    scene, selectedTimeline, uiState.filterAnimatedOnly, uiState.filterSelectedObjectOnly,
    uiState.filterText, selectedLayerId, props.selectedLayerIds, undefined, props.layerScope,
  ), selectedTimeline, uiState.collapsedNodeIds), [scene, selectedTimeline, uiState, selectedLayerId, props.selectedLayerIds, props.layerScope])
  const targets = useMemo(() => rows[0]?.tracks.map(track => track.target) ?? [], [rows])
  const tools = useDopeSheetAuthoring({
    editor: props.editor, timeline: selectedTimeline, targets, selectedKeys: props.selectedKfIds, onSelect: props.onSelectKeyframes,
    playheadMs: props.currentTimeMs, playing: props.isPlaying, collisionPolicy: props.collisionPolicy ?? 'reject',
    clipboardRef: props.timeClipboard, sharedKeys: props.keyClipboard,
  })
  const [positioned, setPositioned] = useState(false)

  return <>
    <DopeSheetCommands tools={tools} fps={scene.composition.frameRate} durationMs={selectedTimeline.durationMs}
      settings={props.settings} onSettings={props.onSettingsChange} positioned={positioned} onPositioned={setPositioned} />
    <DopeSheetNotes key={selectedTimeline.id} timeline={selectedTimeline} editor={props.editor} playheadMs={props.currentTimeMs}
      frameMs={tools.frames ? 1000 / scene.composition.frameRate : 0} locked={tools.locked} onSeek={props.onTimeChange} />
    <div className="dope-sheet-container" onKeyDown={tools.onKeyDown}>
      <DopeSheetGrid {...props} rows={rows} tools={tools} positioned={positioned} />
    </div>
  </>
}
