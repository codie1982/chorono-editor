'use client'

import { useMemo, useRef, useState } from 'react'
import type { UnitQuaternion } from '@/lib/geometry/UnitQuaternion'
import type { SavedModelCharacterPose } from '@/lib/model3d/animation/modelCharacterPose'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import { MAX_MODEL_POSE_DRIVER_SAMPLES, type ModelPoseDriver } from '@/lib/model3d/rig/modelPoseDriver'
import { detailButton } from '../../DetailWorkspaceShell'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

type Measurement = ModelPoseDriver['measurement']
type JointValues = ModelPoseDriver['samples'][number]['joints']

const referenceAxes = [
  { label: '+X', direction: { x: 1, y: 0, z: 0 } },
  { label: '−X', direction: { x: -1, y: 0, z: 0 } },
  { label: '+Y', direction: { x: 0, y: 1, z: 0 } },
  { label: '−Y', direction: { x: 0, y: -1, z: 0 } },
  { label: '+Z', direction: { x: 0, y: 0, z: 1 } },
  { label: '−Z', direction: { x: 0, y: 0, z: -1 } },
] as const

const defaultMeasurement: Measurement = {
  rootId: '', middleId: '', referenceId: '',
  referenceDirection: referenceAxes[3].direction, startDegrees: 90, endDegrees: 35,
}

interface PoseDriverControlsProps {
  nodes: readonly ModelNodeInfo[]
  revision: string
  driver?: ModelPoseDriver
  poses: readonly SavedModelCharacterPose[]
  selectedJointId?: string
  measurement?: { angleDegrees: number; position: number }
  disabled?: boolean
  holdDisabled?: boolean
  holdPositionDisabled?: boolean
  onChange(next: ModelPoseDriver | undefined): void
  onCapture(jointId: string): UnitQuaternion | undefined
}

/** Configure an imported rig's measured pose driver and teach sparse local FK
 * snapshots. Setup and sample selection are local UI state. Only a confirmed
 * edit sends a complete driver source to the editor's history owner. */
export function ModelPoseDriverControls({
  nodes, revision, driver, poses, selectedJointId, measurement, disabled,
  holdDisabled, holdPositionDisabled, onChange, onCapture,
}: PoseDriverControlsProps) {
  const [draft, setDraft] = useState<{ saved?: Measurement; value: Measurement }>()
  const [error, setError] = useState('')
  const authored = driver?.measurement
  const setup = (draft && draft.saved === authored ? draft.value : authored) ?? defaultMeasurement
  const { bones, roots } = useMemo(() => {
    const decodedBones = nodes.filter(node => node.kind === 'Bone')
    const parentIds = new Set(decodedBones.map(node => node.parentId))
    return { bones: decodedBones, roots: decodedBones.filter(node => parentIds.has(node.id)) }
  }, [nodes])
  const children = useMemo(() => bones.filter(node => node.parentId === setup.rootId), [bones, setup.rootId])
  const referenceAxis = referenceAxes.find(({ direction }) =>
    direction.x === setup.referenceDirection.x &&
    direction.y === setup.referenceDirection.y &&
    direction.z === setup.referenceDirection.z
  )
  const sourcePresent = roots.some(node => node.id === setup.rootId)
    && children.some(node => node.id === setup.middleId)
    && nodes.some(node => node.id === setup.referenceId)

  /** Keep a failed edit editable and leave the last valid source active. */
  const commit = (operation: () => void) => {
    try {
      operation()
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  /** Scope staged settings to the saved measurement so Undo restores its UI. */
  const edit = (patch: Partial<Measurement>) => {
    setDraft({ saved: authored, value: { ...setup, ...patch } })
    setError('')
  }

  if (!roots.length && !driver) return null
  return <section aria-label="Pose Driver" className={styles.section}>
    <h3>Pose Driver</h3>
    <fieldset disabled={disabled} className="grid min-w-0 gap-2">
      {driver && <div className={rigStyles.previewBar}>
        <span>Measured angle <output aria-label="Measured angle">{measurement ? `${measurement.angleDegrees.toFixed(1)}°` : 'Unavailable'}</output></span>
        <span>Pose position <output aria-label="Driven pose position">{measurement ? measurement.position.toFixed(3) : '—'}</output></span>
      </div>}
      <details className={rigStyles.bindings} open={!driver || undefined}>
        <summary>Angle measurement</summary>
        <div className={rigStyles.bindingFields}>
          <PoseNodeSelect label="Start bone" nodes={roots} value={setup.rootId} onChange={rootId => {
            const root = roots.find(node => node.id === rootId)
            const child = bones.find(node => node.parentId === rootId)
            edit({ rootId, middleId: child?.id ?? '', referenceId: setup.referenceId || root?.parentId || '' })
          }} />
          <PoseNodeSelect label="End bone" nodes={children} value={setup.middleId} onChange={middleId => edit({ middleId })} />
          <PoseNodeSelect label="Reference node" nodes={nodes} value={setup.referenceId} onChange={referenceId => edit({ referenceId })} />
          <label className={styles.field}>Reference direction
            <select value={referenceAxis?.label ?? ''} onChange={event => {
              const axis = referenceAxes.find(option => option.label === event.currentTarget.value)
              if (axis) edit({ referenceDirection: axis.direction })
            }}>
              {!referenceAxis && <option value="">Custom direction</option>}
              {referenceAxes.map(axis => <option key={axis.label} value={axis.label}>{axis.label} local</option>)}
            </select>
          </label>
          <ModelNumber label="Angle at pose 0 (°)" value={setup.startDegrees} min={0} max={180} step={.5}
            onChange={startDegrees => edit({ startDegrees })} />
          <ModelNumber label="Angle at pose 1 (°)" value={setup.endDegrees} min={0} max={180} step={.5}
            onChange={endDegrees => edit({ endDegrees })} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={detailButton} disabled={!sourcePresent || setup.startDegrees === setup.endDegrees || setup === authored}
              onClick={() => commit(() => {
                const controls = driver ?? { hold: 0, holdPosition: .5, samples: [] }
                onChange({ ...controls, version: 1, assetRevision: revision, measurement: setup })
                setDraft(undefined)
              })}>{driver ? 'Save measurement' : 'Create pose driver'}</button>
            {driver && <button type="button" className={detailButton} onClick={() => commit(() => {
              onChange(undefined)
              setDraft(undefined)
            })}>Remove pose driver</button>}
          </div>
        </div>
      </details>
      {driver && <>
        <PoseHoldSlider value={driver.hold} disabled={holdDisabled}
          onChange={hold => commit(() => onChange({ ...driver, hold }))} />
        <ModelNumber label="Held pose position" value={driver.holdPosition} min={0} max={1} step={.01}
          disabled={holdPositionDisabled} onChange={holdPosition => commit(() => onChange({ ...driver, holdPosition }))} />
        {(holdDisabled || holdPositionDisabled) && <p className={styles.muted}>Wire Parameters controls the linked hold input.</p>}
        <TeachPoseSamples bones={bones} driver={driver} poses={poses} selectedJointId={selectedJointId}
          onCapture={onCapture} onChange={onChange} commit={commit} />
      </>}
    </fieldset>
    {error && <p role="alert" className={rigStyles.faceError}>{error}</p>}
  </section>
}

/** Pick a revision-bound node by ID, even when several nodes share a name. */
function PoseNodeSelect({ label, nodes, value, onChange }: {
  label: string; nodes: readonly ModelNodeInfo[]; value: string; onChange(value: string): void
}) {
  return <label className={styles.field}>{label}
    <select value={value} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">Choose node</option>
      {nodes.map(node => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
    </select>
  </label>
}

/** Commit one source edit on pointer release. Keyboard steps write immediately;
 * cancellation discards the temporary slider value. */
function PoseHoldSlider({ value, disabled, onChange }: { value: number; disabled?: boolean; onChange(value: number): void }) {
  const pointer = useRef<number | undefined>()
  const [pending, setPending] = useState<number>()
  const shown = pending ?? value
  const clear = () => {
    pointer.current = undefined
    setPending(undefined)
  }
  return <label className={rigStyles.morph}>
    <span>Hold pose</span>
    <input type="range" min={0} max={1} step={.01} value={shown} disabled={disabled}
      aria-valuetext={`${Math.round(shown * 100)} percent`}
      onPointerDown={event => {
        if (event.button !== 0) return
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onChange={event => {
        const next = event.currentTarget.valueAsNumber
        if (pointer.current !== undefined) setPending(next)
        else onChange(next)
      }}
      onPointerUp={event => {
        if (pointer.current !== event.pointerId) return
        const next = event.currentTarget.valueAsNumber
        clear()
        if (next !== value) onChange(next)
      }}
      onPointerCancel={clear} onLostPointerCapture={clear} />
    <output aria-hidden="true">{Math.round(shown * 100)}%</output>
  </label>
}

/** Teach a whole named pose or update only the chosen bone. Other samples
 * and the stored offsets of other bones at the current position are preserved. */
function TeachPoseSamples({ bones, driver, poses, selectedJointId, onCapture, onChange, commit }: {
  bones: readonly ModelNodeInfo[]; driver: ModelPoseDriver; poses: readonly SavedModelCharacterPose[]; selectedJointId?: string
  onCapture(jointId: string): UnitQuaternion | undefined; onChange(next: ModelPoseDriver): void; commit(operation: () => void): void
}) {
  const [position, setPosition] = useState(0)
  const [poseId, setPoseId] = useState('')
  const [target, setTarget] = useState<string>()
  const namedPoses = useMemo(() => poses.filter(pose => Object.keys(pose.joints).length), [poses])
  const pose = namedPoses.find(item => item.id === poseId)
  const eligibleBones = useMemo(() => pose ? bones.filter(node => Object.hasOwn(pose.joints, node.id)) : bones, [bones, pose])
  const selected = eligibleBones.find(node => node.id === (target ?? (pose ? undefined : selectedJointId)))
  const sample = driver.samples.find(item => item.position === position)
  const canAddSample = driver.samples.length < MAX_MODEL_POSE_DRIVER_SAMPLES
  const canTeach = !!(selected || pose) && (!!sample || canAddSample)
  const canRemove = selected ? !!sample?.joints[selected.id] : !!sample

  /** Merge offsets at exactly one normalized input with stable sample ordering. */
  const write = (joints: JointValues) => {
    const samples = driver.samples.filter(item => item.position !== position)
    if (Object.keys(joints).length) samples.push({ position, joints })
    onChange({ ...driver, samples: samples.sort((left, right) => left.position - right.position) })
  }

  const teach = () => commit(() => {
    if (!selected && pose) {
      write({ ...sample?.joints, ...pose.joints })
      return
    }
    if (!selected) return
    const value = pose ? pose.joints[selected.id] : onCapture(selected.id)
    if (!value) throw new Error('Select a bone with an editable FK offset.')
    write({ ...sample?.joints, [selected.id]: value })
  })

  const remove = () => commit(() => {
    if (!selected) write({})
    else {
      const joints = { ...sample?.joints }
      delete joints[selected.id]
      write(joints)
    }
  })

  return <div className={rigStyles.vectors}>
    <h4>Teach Pose</h4>
    <label className={styles.field}>Pose source
      <select value={pose?.id ?? ''} onChange={event => {
        setPoseId(event.currentTarget.value)
        setTarget(undefined)
      }}>
        <option value="">Current FK test pose</option>
        {namedPoses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <label className={styles.field}>Pose target
      <select value={selected?.id ?? ''} onChange={event => setTarget(event.currentTarget.value)}>
        <option value="">{pose ? 'All bones in named pose' : 'Choose a bone'}</option>
        {eligibleBones.map(node => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
      </select>
    </label>
    <ModelNumber label="Sample position" value={position} min={0} max={1} step={.01} onChange={setPosition} />
    {!sample && !canAddSample && <p className={styles.muted}>Select an existing sample or remove one to teach a new position.</p>}
    {!!driver.samples.length && <div className="flex flex-wrap gap-2" role="group" aria-label="Taught pose samples">
      {driver.samples.map(item => <button key={item.position} type="button" className={detailButton} aria-pressed={position === item.position}
        onClick={() => setPosition(item.position)}>{item.position} · {Object.keys(item.joints).length} bones</button>)}
    </div>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={detailButton} disabled={!canTeach} onClick={teach}>Teach pose sample</button>
      <button type="button" className={detailButton} disabled={!canRemove} onClick={remove}>
        {selected ? 'Remove bone from sample' : 'Remove pose sample'}
      </button>
    </div>
  </div>
}
