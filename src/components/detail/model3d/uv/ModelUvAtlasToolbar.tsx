'use client'

import type { UvComponentMode } from '@/lib/model3d/uv/uvTopology'
import type { SelectionRegionStyle } from '@/lib/selection/selectionGesture'
import { ModelUvAction } from './ModelUvAction'
import type { ModelUvAtlasActions } from './useModelUvAtlasActions'
import styles from './ModelUvAtlasToolbar.module.css'

export type UvAtlasTool = 'select' | Exclude<SelectionRegionStyle, 'paint'> | 'move' | 'rotate' | 'scale'

/** Only these tools can give a component or its handles transform ownership. */
export function isUvAtlasTransformTool(tool: UvAtlasTool): tool is 'move' | 'rotate' | 'scale' {
  return tool === 'move' || tool === 'rotate' || tool === 'scale'
}

const components = [
  { mode: 'point', label: 'Vertex', icon: 'point', hint: 'Select individual UV vertices.' },
  { mode: 'edge', label: 'Edge', icon: 'edge', hint: 'Select UV edges and seam boundaries.' },
  { mode: 'face', label: 'Face', icon: 'face', hint: 'Select the UV representation of a model face.' },
  { mode: 'island', label: 'Island', icon: 'island', hint: 'Select a connected UV island.' },
] as const

const tools = [
  { id: 'select', label: 'Select UVs', icon: 'select', hint: 'Click a UV component or drag a box. Shift or Command adds; Alt removes.' },
  { id: 'box', label: 'Box select UV', icon: 'marquee', hint: 'Drag a rectangle to select the UV components it touches.' },
  { id: 'circle', label: 'Circle select UV', icon: 'circleMarquee', hint: 'Drag from the center of a circular UV selection.' },
  { id: 'lasso', label: 'Lasso select UV', icon: 'lasso', hint: 'Draw a freehand selection around UV components.' },
  { id: 'move', label: 'Move UVs', icon: 'move', hint: 'Drag selected UV components to a new position.' },
  { id: 'rotate', label: 'Rotate UVs', icon: 'rotate', hint: 'Drag around the center of the UV selection.' },
  { id: 'scale', label: 'Scale UVs', icon: 'scale', hint: 'Drag a handle to resize the selected UV components.' },
] as const

/** Put the component modes and direct editing actions on the atlas, using
 * the same selection, pin settings and preview commands as the inspector. */
export function ModelUvAtlasToolbar({ mode, onMode, tool, onTool, actions, live, onLive, disabled, canSelect, canClear, onClear }: {
  mode?: UvComponentMode
  onMode(mode: UvComponentMode): void
  tool: UvAtlasTool
  onTool(tool: UvAtlasTool): void
  actions: ModelUvAtlasActions
  live: boolean
  onLive(): void
  disabled: boolean
  canSelect: boolean
  canClear: boolean
  onClear(): void
}) {
  return <div role="toolbar" aria-label="UV Layout tools" className={styles.toolbar}>
    <div role="group" aria-label="UV selection modes" className={styles.group}>
      {components.map(({ mode: value, label, icon, hint }) => <ModelUvAction key={value} shortcut={value} label={label} icon={icon} hint={hint}
        aria-pressed={mode === value} disabled={disabled || !canSelect} onClick={() => onMode(value)} />)}
    </div>
    <div role="group" aria-label="UV transform tools" className={styles.group}>
      {tools.map(({ id, label, icon, hint }) => <ModelUvAction key={id} shortcut={id === 'circle' || id === 'lasso' ? undefined : id} label={label} icon={icon} hint={hint}
        aria-pressed={tool === id} disabled={disabled || !canSelect || !mode} onClick={() => onTool(tool === id ? 'select' : id)} />)}
      <ModelUvAction label="Clear UV selection" shortcut="clear" icon="clearSelection" hint="Deselect components in the linked UV views."
        disabled={disabled || !canClear} onClick={onClear} />
    </div>
    <div role="group" aria-label="UV pins and joins" className={styles.group}>
      <ModelUvAction label="Pin selected UVs" shortcut="pin" icon="pin" hint="Pin selected vertices using the active constraint and weight."
        disabled={disabled || !actions.canPin} onClick={() => actions.pin()} />
      <ModelUvAction label="Unpin selected UVs" shortcut="unpin" icon="unpin" hint="Remove pin constraints from selected vertices."
        disabled={disabled || !actions.canUnpin} onClick={() => actions.pin(true)} />
      <ModelUvAction label="Live Unwrap" shortcut="live" icon="refresh" hint="Drag pin targets to unwrap their UV islands interactively."
        aria-pressed={live} disabled={!actions.canToggleLive} onClick={onLive} />
      <ModelUvAction label="Cut UV" shortcut="cut" icon="cut" hint="Split UVs along the selected two-sided edges."
        disabled={disabled || !actions.canCut} onClick={actions.cut} />
      <ModelUvAction label="Preview Stitch" shortcut="stitch" icon="link" hint="Align matching seams using the UV Join settings."
        disabled={disabled || !actions.canStitch} onClick={actions.stitch} />
      <ModelUvAction label="Preview Weld" shortcut="weld" icon="weld" hint="Join the selected matching UV vertices or seams."
        disabled={disabled || !actions.canWeld} onClick={actions.weld} />
    </div>
  </div>
}
