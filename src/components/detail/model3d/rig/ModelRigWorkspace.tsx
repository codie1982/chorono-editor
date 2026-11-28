'use client'

import type { ModelNodeInfo, ModelVector } from '@/lib/model3d/content/types'
import type { ModelRigProjection } from '@/lib/model3d/inspection/types'
import type { ReactNode } from 'react'
import styles from '../ModelTaskWorkspace.module.css'

/** Draw joints and finite solve diagnostics over the live viewport. Selection
 * continues to use the Skeleton panel. */
export function ModelRigOverlay({ projection: { joints, target, pole, ikStatus }, active, width, height }: { projection: ModelRigProjection; active?: string; width: number; height: number }) {
  const byId = new Map(joints.map(joint => [joint.id, joint]))
  const issue = ikStatus === 'unsupported-transform' ? 'IK requires positive, uniform transforms'
    : ikStatus === 'degenerate-chain' ? 'IK chain has a collapsed link'
    : ikStatus === 'clamped' ? 'IK target is outside reach' : undefined
  if (!joints.length && !issue) return null
  return <svg className="pointer-events-none absolute inset-0 z-[3] h-full w-full" role="img" aria-label="Projected skeleton" viewBox={`0 0 ${width} ${height}`}>
    {issue && <g><desc>{issue}</desc>
      <text x="12" y={height - 16} fontSize="12" fill="#ffbe7d" paintOrder="stroke" stroke="#081628" strokeWidth="4">{issue}</text>
    </g>}
    {joints.map(joint => {
      const parent = joint.parentId && byId.get(joint.parentId)
      return parent && <g key={joint.id}>
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke="#081628" strokeWidth="5" />
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke="#81ceff" strokeWidth="2.5" />
      </g>
    })}
    {joints.map(joint => <circle key={joint.id} cx={joint.x} cy={joint.y} r={active === joint.id ? 6 : 4}
      data-rig-joint={joint.id} stroke="#081628" strokeWidth="1.5" fill={active === joint.id ? '#ffbe7d' : '#81ceff'} />)}
    {target && <g data-rig-guide="target" transform={`translate(${target.x} ${target.y})`}>
      <circle r="8" fill="#19283c" stroke="#ffbe7d" strokeWidth="2" /><path d="M-4 0H4M0-4V4" stroke="#ffbe7d" />
      <text x="11" y="-7" fontSize="11" fill="#ffbe7d" paintOrder="stroke" stroke="#081628" strokeWidth="2">IK Target</text>
    </g>}
    {pole && <g data-rig-guide="pole" transform={`translate(${pole.x} ${pole.y})`}>
      <path d="M0-7 7 0 0 7-7 0Z" fill="#19283c" stroke="#9dd9ff" strokeWidth="2" />
      <text x="10" y="-6" fontSize="11" fill="#9dd9ff" paintOrder="stroke" stroke="#081628" strokeWidth="2">Pole</text>
    </g>}
  </svg>
}

/** Browse the joints from the selected asset. Parent IDs refer to the same
 * decoded GLB inventory as the viewport and never author pose keys. */
export function ModelRigSkeleton({ target, nodes, active, onSelect }: {
  target?: string; nodes: readonly ModelNodeInfo[]; active?: string; onSelect(nodeId: string): void
}) {
  const joints = nodes.filter(node => node.kind === 'Bone')
  const byId = new Map(nodes.map(node => [node.id, node]))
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
    {joints.length ? <div className={styles.list}>{joints.map(joint => <button key={joint.id} type="button" className={styles.listButton}
      aria-pressed={active === joint.id} onClick={() => onSelect(joint.id)} style={{ marginInlineStart: depth(joint) * 10 }}>
      {joint.name}
    </button>)}</div> : <p className={styles.muted}>Select an imported model with a skeleton.</p>}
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
