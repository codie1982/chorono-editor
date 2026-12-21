'use client'

import { Fragment, useMemo, useState } from 'react'
import { FACE_LABELS } from '@/lib/model3d/animation/modelTrackPresentation'
import type { ModelInventory } from '@/lib/model3d/content/types'
import { inspectModelFace } from '@/lib/model3d/face/inspectModelFace'
import type { Model3DData } from '@/lib/model3d/types'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

const writers = { base: 'Base pose', clip: 'Clip', wire:'Wire' }
const statuses: Record<string, string> = {
  ready: 'Ready', partial: 'Partial', locked: 'Locked', stale: 'Stale binding', missing: 'Missing target', unbound: 'Unassigned',
}

/** Inspect the unsampled draft's active clip at model time, excluding test
 * poses. Borrow the loaded inventory only during the read. Closed disclosures
 * skip evaluation and a stale asset shows a diagnostic instead of old values. */
export function ModelFaceInventory({ data, inventory, instanceId, timeMs }: {
  data: Model3DData; inventory: ModelInventory; instanceId: string; timeMs: number
}) {
  const [open, setOpen] = useState(false)
  const report = useMemo(() => {
    if (!open) return null
    try {
      return inspectModelFace(data, inventory, instanceId, { timeMs, limit: 1 })
    } catch (error) {
      return error instanceof Error ? error.message : 'Face inventory unavailable.'
    }
  }, [open, data, inventory, instanceId, timeMs])

  return <details className={rigStyles.bindings} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Face inventory</summary>
    {typeof report === 'string' ? <p role="status" className={rigStyles.bindingFields}>{report}</p>
      : report && <div className={rigStyles.bindingFields}>
        <div className={styles.muted}>
          <p className="break-all">{report.instanceId} · <span title={report.assetRevision}>{report.assetRevision.slice(0, 10)}</span></p>
          <p>Nodes · {report.totalNodes} imported · {report.savedNodeCount} saved</p>
          <p>Bones · {report.boneCount} · Morph targets · {report.morphCount}</p>
          <p>Draft at {Math.round(report.timeMs)} ms · Test pose excluded</p>
          {report.clipId && <p className="break-all">Clip {report.clipId} · {Math.round(report.localTimeMs)} ms</p>}
          {report.nativeClipId && report.nativeTimeMs !== null &&
            <p className="break-all">GLB {report.nativeClipId} · {Math.round(report.nativeTimeMs)} ms</p>}
        </div>
        <dl aria-label="Face roles" className={styles.facts}>
          {report.roles.map(({ role, status, writer, value, targets }) => <Fragment key={role}>
            <dt>{FACE_LABELS[role]}
              {targets.map(target => <div key={target.side} title={target.name}>
                {target.nodeId}{target.index !== undefined && ` · #${target.index}`}{target.owner && ` · ${target.owner}`}
              </div>)}
            </dt>
            <dd>
              {value !== null && <span>{Math.round(value * 100)}% </span>}
              {writer && (writers[writer] ?? writer)}
              {(!writer || status !== 'ready') && <div>{statuses[status] ?? status}</div>}
            </dd>
          </Fragment>)}
        </dl>
        {Array.from(new Set(report.roles.map(role => role.nextStep))).map(step => step &&
          <p key={step} className={styles.muted}>{step}</p>)}
      </div>}
  </details>
}
