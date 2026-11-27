'use client'

import type { ModelNodeInfo, ModelVector } from '@/lib/model3d/content/types'
import type { ModelJointPoint } from '@/lib/model3d/inspection/types'
import styles from '../ModelTaskWorkspace.module.css'

/** Draw existing joints over the live viewport. Selection continues to use the Skeleton panel. */
export function ModelRigOverlay({ joints, active, width, height }: { joints: readonly ModelJointPoint[]; active?: string; width: number; height: number }) {
  const byId = new Map(joints.map(joint => [joint.id, joint]))
  if (!joints.length) return null
  return <svg className="pointer-events-none absolute inset-0 z-[3] h-full w-full" role="img" aria-label="Projected skeleton" viewBox={`0 0 ${width} ${height}`}>
    {joints.map(joint => {
      const parent = joint.parentId && byId.get(joint.parentId)
      return parent && <g key={joint.id}>
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke="#081628" strokeWidth="5" />
        <path d={`M${parent.x} ${parent.y}L${joint.x} ${joint.y}`} stroke="#81ceff" strokeWidth="2.5" />
      </g>
    })}
    {joints.map(joint => <circle key={joint.id} cx={joint.x} cy={joint.y} r={active === joint.id ? 6 : 4}
      stroke="#081628" strokeWidth="1.5" fill={active === joint.id ? '#ffbe7d' : '#81ceff'} />)}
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
    <header className={styles.panelHeader}><h2>{target ?? 'Rig Setup'}</h2><p>Skeleton</p></header>
    {joints.length ? <div className={styles.list}>{joints.map(joint => <button key={joint.id} type="button" className={styles.listButton}
      aria-pressed={active === joint.id} onClick={() => onSelect(joint.id)} style={{ marginInlineStart: depth(joint) * 10 }}>
      {joint.name}
    </button>)}</div> : <p className={styles.muted}>Select an imported model with a skeleton.</p>}
  </section>
}

/** Inspect the source rest coordinates for the selected joint in local glTF units. */
export function ModelRigInspector({ joint, parent, joints }: { joint?: ModelNodeInfo; parent?: string; joints: number }) {
  const format = (value: number) => Number(value.toFixed(3)).toString()
  const values = (value: ModelVector) => [value.x, value.y, value.z].map(format).join(' / ')
  return <section aria-label="Rig inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{joint?.name ?? 'Rig Setup'}</h2><p>Imported rest pose</p></header>
    <div className={styles.section}><h3>Skeleton</h3><dl className={styles.facts}>
      <dt>Joints</dt><dd>{joints}</dd>{joint && <><dt>Parent</dt><dd>{parent ?? 'Scene root'}</dd></>}
    </dl></div>
    {joint && <div className={styles.section}><h3>Rest Transform</h3><dl className={styles.facts}>
      <dt>Local position</dt><dd>{values(joint.position)}</dd><dt>Rotation (°)</dt><dd>{values(joint.rotation)}</dd>
      <dt>Scale</dt><dd>{values(joint.scale)}</dd>
    </dl><p className={styles.muted}>XYZ · glTF local coordinates</p></div>}
  </section>
}
