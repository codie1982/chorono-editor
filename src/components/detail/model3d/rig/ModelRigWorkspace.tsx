'use client'

import type { ModelNodeInfo, ModelVector } from '@/lib/model3d/content/types'
import type { ModelRigProjection } from '@/lib/model3d/inspection/types'
import { useState, type ReactNode } from 'react'
import ContextMenu from '@/components/ui/ContextMenu'
import { contextMenuAnchor, isContextKey, projectAction } from '@/components/desktop/projectMenus'
import { nativeBoneBranch } from '@/lib/model3d/rig/nativeSkeletonAuthoring'
import type { NativeBone } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import styles from '../ModelTaskWorkspace.module.css'

/** Report the current sampled IK issue in the viewport's status stack. */
export function ModelRigDiagnostic({ status }: { status?: ModelRigProjection['ikStatus'] }) {
  const issue = status === 'unsupported-transform' ? 'IK requires positive, uniform transforms'
    : status === 'degenerate-chain' ? 'IK chain has a collapsed link'
    : status === 'straight-knee' ? 'Foot IK · Straight knee, check the pole direction'
    : status === 'clamped' ? 'IK target is outside reach' : undefined
  return issue ? <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-amber-200">{issue}</p> : null
}

/** Draw joints over the live viewport. Separate FK buttons from the editable
 * rest joint hit targets when both controls share the same viewport. */
export function ModelRigOverlay({ projection: { joints, target, pole, fkHelpers }, active, draftBones, onHelper, separateHelpers, width, height }: {
  projection: ModelRigProjection; active?: string; draftBones?: readonly string[]; onHelper?(boneId: string): void
  separateHelpers?: boolean; width: number; height: number
}) {
  const isDraft = (id: string) => draftBones?.includes(id.replace(/:tail$/, ''))
  const byId = new Map(joints.map(joint => [joint.id, joint]))
  // The 28 px joint button and rotated 22 px FK button need separate hit areas.
  const helpers = onHelper && fkHelpers?.map(helper => ({
    ...helper, buttonX: helper.x + (separateHelpers ? (helper.x + 48 < width ? 32 : -32) : 0),
  }))
  if (!joints.length) return null
  return <><svg className="pointer-events-none absolute inset-0 z-[3] h-full w-full" role="img" aria-label={draftBones ? "Projected bone chain preview" : "Projected skeleton"} viewBox={`0 0 ${width} ${height}`}>
    {joints.map(joint => {
      const parent = joint.parentId && byId.get(joint.parentId)
      return parent && <g key={joint.id}>
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke="#081628" strokeWidth="5" />
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke={isDraft(joint.id) ? "#c4ff8e" : "#81ceff"} strokeDasharray={isDraft(joint.id) ? "5 3" : undefined} strokeWidth="2.5" />
      </g>
    })}
    {joints.map(joint => <circle key={joint.id} cx={joint.x} cy={joint.y} r={active === joint.id ? 6 : 4}
      data-rig-joint={joint.id} stroke="#081628" strokeWidth="1.5" fill={isDraft(joint.id) ? '#c4ff8e' : active === joint.id ? '#ffbe7d' : '#81ceff'} />)}
    {separateHelpers && helpers && helpers.map(helper => <line key={helper.id} x1={helper.x} x2={helper.buttonX} y1={helper.y} y2={helper.y}
      stroke="#e5b4ff" strokeDasharray="2 3" />)}
    {target && <g data-rig-guide="target" transform={`translate(${target.x} ${target.y})`}>
      <circle r="8" fill="#19283c" stroke="#ffbe7d" strokeWidth="2" /><path d="M-4 0H4M0-4V4" stroke="#ffbe7d" />
      <text x="11" y="-7" fontSize="11" fill="#ffbe7d" paintOrder="stroke" stroke="#081628" strokeWidth="2">IK Target</text>
    </g>}
    {pole && <g data-rig-guide="pole" transform={`translate(${pole.x} ${pole.y})`}>
      <path d="M0-7 7 0 0 7-7 0Z" fill="#19283c" stroke="#9dd9ff" strokeWidth="2" />
      <text x="10" y="-6" fontSize="11" fill="#9dd9ff" paintOrder="stroke" stroke="#081628" strokeWidth="2">Pole</text>
    </g>}
  </svg>
    {onHelper && helpers && helpers.map(helper => <button type="button" key={helper.id} aria-label={`Select ${helper.name} helper`}
      title={helper.name} aria-pressed={active === helper.id}
      className={styles.rigViewportHelper} style={{ left: helper.buttonX, top: helper.y }}
      onClick={() => onHelper(helper.id)} />)}
  </>
}

/** Browse the joints from the selected asset or authored rig. Only owned
 * bones provide the contextual deletion action. The owner commits the edit. */
export function ModelRigSkeleton({ target, nodes, active, emptyMessage, onSelect, deletion }: {
  target?: string; nodes: readonly ModelNodeInfo[]; active?: string; emptyMessage?: string; onSelect(nodeId: string): void
  deletion?: { scope: string; bones: readonly NativeBone[]; remove(nodeId: string): void }
}) {
  const [menu, setMenu] = useState<{ scope: string; id: string; x: number; y: number; anchor: HTMLButtonElement }>()
  const joints = nodes.filter(node => node.kind === 'Bone')
  const byId = new Map(nodes.map(node => [node.id, node]))
  const menuJoint = menu && deletion?.scope === menu.scope ? byId.get(menu.id) : undefined
  const editableIds = new Set(deletion?.bones.map(bone => bone.id))
  const count = menuJoint && deletion ? nativeBoneBranch(deletion.bones, menuJoint.id).size : 0
  const open = (joint: ModelNodeInfo, anchor: HTMLButtonElement, x: number, y: number) => {
    if (deletion && editableIds.has(joint.id)) setMenu({ scope: deletion.scope, id: joint.id, anchor, x, y })
  }
  /** Count bone ancestors through intermediary glTF groups, bounded by inventory size. */
  const depth = (node: ModelNodeInfo) => {
    let level = 0, parent = node.parentId
    for (let n = 0; parent && n < nodes.length && level < 6; n++) {
      const item = byId.get(parent)
      if (item?.kind === 'Bone') level++
      parent = item?.parentId ?? null
    }
    return level
  }
  return <section aria-label="Rig skeleton" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'Skeleton'}</h2><p>Skeleton</p></header>
    {joints.length ? <div className={styles.list}>{joints.map(joint => {
      const editable = editableIds.has(joint.id)
      return <button key={joint.id} type="button" className={styles.listButton}
        aria-pressed={active === joint.id} onClick={() => onSelect(joint.id)} style={{ marginInlineStart: depth(joint) * 10 }}
        aria-haspopup={editable ? 'menu' : undefined} aria-keyshortcuts={editable ? 'Shift+F10' : undefined}
        onContextMenu={editable ? event => {
          event.preventDefault(); event.stopPropagation(); open(joint, event.currentTarget, event.clientX, event.clientY)
        } : undefined}
        onKeyDown={editable ? event => {
          if (!isContextKey(event)) return
          event.preventDefault(); event.stopPropagation()
          const { clientX, clientY } = contextMenuAnchor(event.currentTarget)
          open(joint, event.currentTarget, clientX, clientY)
        } : undefined}>
        {joint.name}
      </button>
    })}</div> : <p className={styles.muted}>{emptyMessage ?? 'Select an imported model with a skeleton.'}</p>}
    {menu && deletion && menuJoint && count > 0 && <ContextMenu x={menu.x} y={menu.y} label={`${menuJoint.name} actions`}
      autoFocus portalTarget={menu.anchor.closest('dialog')} items={[
        projectAction('Delete Bone', 'trash', () => {
          if (count > 1 && !menu.anchor.ownerDocument.defaultView?.confirm(`Delete “${menuJoint.name}” and its ${count - 1} descendant ${count === 2 ? 'bone' : 'bones'}?`)) return
          deletion.remove(menuJoint.id)
        }),
      ]} onClose={() => { setMenu(undefined); menu.anchor.focus({ preventScroll: true }) }} />}
  </section>
}

/** Inspect the source rest coordinates for the selected joint in local glTF units. */
export function ModelRigInspector({ joint, parent, joints, children }: { joint?: ModelNodeInfo; parent?: string; joints: number; children?: ReactNode }) {
  const format = (value: number) => Number(value.toFixed(3)).toString()
  const values = (value: ModelVector) => [value.x, value.y, value.z].map(format).join(' / ')
  return <section aria-label="Rig inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{joint?.name ?? 'Skeleton'}</h2>{joint && <p>Selected joint</p>}</header>
    {children}
    <details className={styles.section}><summary className="cursor-pointer">Skeleton and Rest Transform</summary><dl className={styles.facts}>
      <dt>Joints</dt><dd>{joints}</dd>{joint && <><dt>Parent</dt><dd>{parent ?? 'Scene root'}</dd></>}
    </dl>
    {joint && <><dl className={styles.facts}>
      <dt>Local position</dt><dd>{values(joint.position)}</dd><dt>Rotation (°)</dt><dd>{values(joint.rotation)}</dd>
      <dt>Scale</dt><dd>{values(joint.scale)}</dd>
    </dl><p className={styles.muted}>XYZ · glTF local coordinates</p></>}
    </details>
  </section>
}
