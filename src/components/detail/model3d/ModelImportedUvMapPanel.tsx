'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ModelContentInstance, ModelInventory } from '@/lib/model3d/content/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { UvMapSettings } from '@/lib/model3d/modeling/stack/UvMapModifier'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import { IMPORTED_UV_FACE_LIMIT, IMPORTED_UV_POINT_LIMIT, importedUvChannels, writeImportedUvMaps } from '@/lib/model3d/uv/importedUvChannels'
import { evaluateImportedUvMaps, IMPORTED_UV_MAP_LIMIT, type ImportedUvMap } from '@/lib/model3d/uv/importedUvMap'
import { defaultUvProjectionFrame, fitUvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'
import { ModelUvMapModifierSettings, type UvModifierGizmo } from './ModelUvMapModifierSettings'
import type { UvGizmoControls } from './uv/ModelUvGizmoOverlay'
import styles from './ModelMeshInspector.module.css'

interface ModelImportedUvMapPanelProps {
  source: Model3DData
  instanceId: string
  nodeId: string
  instance: ModelContentInstance
  inventory: ModelInventory
  measure: ModelMeasurementSettings
  resource: Model3DResource | undefined
  primary: Model3DResource | undefined
  lookup: ModelResourceLookup
  onPreview(value?: Model3DData): void
  onGizmoChange(value?: UvGizmoControls): void
  onApply(before: Model3DData, after: Model3DData): void
}

interface ImportedMapDraft {
  basis: ModelContentInstance
  meshId: string
  maps: readonly ImportedUvMap[]
}

/** Edit one decoded imported mesh's revision-bound UV stack. Numeric and
 * viewport settings share a temporary list until Apply writes the model once. */
export function ModelImportedUvMapPanel({ source, instanceId, nodeId, instance, inventory, measure, resource, primary, lookup,
  onPreview, onGizmoChange, onApply }: ModelImportedUvMapPanelProps) {
  const meshes = inventory.uvMeshes?.[nodeId] ?? []
  const supported = meshes.filter(mesh => mesh.uvSets.length && mesh.vertexCount <= IMPORTED_UV_POINT_LIMIT
    && mesh.triangleCount <= IMPORTED_UV_FACE_LIMIT)
  const [meshId, setMeshId] = useState<string>()
  const [id, setId] = useState<string>()
  const [mode, setMode] = useState<'mapping' | 'gizmo'>('mapping')
  const [draft, setDraft] = useState<ImportedMapDraft>()
  const [gizmo, setGizmo] = useState<UvModifierGizmo>()
  const mesh = supported.find(mesh => mesh.id === meshId) ?? supported[0]
  const activeDraft = draft?.basis === instance && draft.meshId === mesh?.id ? draft : undefined
  const authored = mesh && instance.meshUvs?.[nodeId]?.[mesh.id]
  const maps = activeDraft?.maps ?? authored?.maps ?? []
  const selected = maps.find(map => map.id === id) ?? maps.at(-1)
  const rest = useMemo(() => mesh && resource?.readUvMesh?.(nodeId, mesh), [mesh, nodeId, resource])
  const faces = rest?.projectionFaces
  const channels = mesh ? importedUvChannels(mesh, authored) : []
  const result = useMemo(() => {
    if (!activeDraft || !mesh || !faces || !source.content) return undefined
    try {
      const base = importedUvChannels(mesh, authored)
      evaluateImportedUvMaps(base, activeDraft.maps, faces)
      const next = writeImportedUvMaps(instance, inventory, nodeId, mesh.id, activeDraft.maps)
      return { model: { ...source, content: { ...source.content, instances: { ...source.content.instances, [instanceId]: next } } } }
    } catch (failure) {
      return { error: failure instanceof Error ? failure.message : String(failure) }
    }
  }, [activeDraft, authored, faces, instance, instanceId, inventory, mesh, nodeId, source])
  useEffect(() => {
    onPreview(result?.model)
    return () => onPreview(undefined)
  }, [onPreview, result])
  useEffect(() => {
    const ownerMatrix = gizmo && mesh && primary?.inspector?.uvWorldMatrix?.(source, { instanceId, nodeId, meshId: mesh.id }, lookup)
    if (ownerMatrix && gizmo) onGizmoChange({ frame: gizmo.frame, options: gizmo.mapping, ownerMatrix, onFrame: gizmo.update })
    else onGizmoChange(undefined)
    return () => onGizmoChange(undefined)
  }, [gizmo, instanceId, lookup, mesh, nodeId, onGizmoChange, primary, source])

  const replace = useCallback((apply: (maps: readonly ImportedUvMap[]) => readonly ImportedUvMap[]) => {
    if (!mesh) return
    setDraft(previous => {
      const current = previous?.basis === instance && previous.meshId === mesh.id ? previous.maps : authored?.maps ?? []
      return { basis: instance, meshId: mesh.id, maps: apply(current) }
    })
  }, [authored, instance, mesh])
  const change = useCallback((patch: Readonly<Record<string, unknown>>) => {
    replace(values => values.map(map => map.id === selected?.id ? { ...map, settings: { ...map.settings, ...patch } as UvMapSettings } : map))
  }, [replace, selected?.id])

  /** Reorder by stable record IDs in the stack's base-to-output order. */
  const move = (direction: -1 | 1) => replace(values => {
    const index = values.findIndex(value => value.id === selected?.id), target = index + direction
    if (index < 0 || target < 0 || target >= values.length) return values
    const next = [...values]
    const previous = next[index]
    next[index] = next[target]
    next[target] = previous
    return next
  })

  if (!mesh || !faces || !channels.length) return <p className={styles.muted}>UVW Map requires an editable imported mesh with a UV channel.</p>
  return <section aria-label="Imported modifier stack" className={styles.inspector}>
    <label className={styles.row}>Mesh
      <select aria-label="Imported UVW mesh" className={styles.select} value={mesh.id} disabled={!!activeDraft}
        onChange={event => { setMeshId(event.target.value); setId(undefined); setMode('mapping') }}>
        {supported.map((item, index) => <option key={item.id} value={item.id}>Mesh {index + 1} · {item.triangleCount} triangles</option>)}
      </select>
    </label>
    <button type="button" className={styles.button} disabled={maps.length >= IMPORTED_UV_MAP_LIMIT}
      onClick={() => {
        const record: ImportedUvMap = { id: `uvw_${crypto.randomUUID().replaceAll('-', '')}`, enabled: true, settings: {
          channelId: channels[0].id, mapping: { kind: 'box' }, frame: fitUvProjectionFrame(faces, defaultUvProjectionFrame),
        } }
        replace(values => [...values, record])
        setId(record.id)
        setMode('mapping')
      }}>Add UVW Map</button>
    <ol aria-label="Imported modifier evaluation order" className={styles.stackList}>
      {[...maps].reverse().map((map, index) => <li key={map.id} className={styles.stackRow}>
        <label className={styles.stackToggle}><input type="checkbox" aria-label={`Enable UVW Map ${maps.length - index}`}
          checked={map.enabled} onChange={event => {
            const enabled = event.target.checked
            replace(values => values.map(entry => entry.id === map.id ? { ...entry, enabled } : entry))
          }} /></label>
        <button type="button" className={styles.stackName} aria-pressed={selected?.id === map.id}
          onClick={() => { setId(map.id); setMode('mapping') }}>{maps.length - index} · UVW Map</button>
        <button type="button" className={styles.button} aria-label={`Remove UVW Map ${maps.length - index}`}
          onClick={() => replace(values => values.filter(entry => entry.id !== map.id))}>Remove</button>
      </li>)}
    </ol>
    {selected && <>
      <div className={styles.actions} role="group" aria-label="Imported UVW Map modes">
        <button type="button" className={styles.button} aria-pressed={mode === 'mapping'} onClick={() => setMode('mapping')}>Mapping</button>
        <button type="button" className={styles.button} aria-pressed={mode === 'gizmo'} onClick={() => setMode('gizmo')}>Gizmo</button>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={maps.indexOf(selected) >= maps.length - 1}
          onClick={() => move(1)}>Toward output</button>
        <button type="button" className={styles.button} disabled={maps.indexOf(selected) === 0}
          onClick={() => move(-1)}>Toward base</button>
      </div>
      <ModelUvMapModifierSettings key={selected.id} id={selected.id} settings={selected.settings} faces={faces} channels={channels}
        measure={measure} mode={mode} onChange={change} onGizmoChange={setGizmo} allowXyz={false} allowPhysical={false} />
    </>}
    {result?.error && <p role="alert">{result.error}</p>}
    {activeDraft && <div className={styles.actions}>
      <button type="button" className={styles.button} disabled={!result?.model} onClick={() => {
        if (result?.model) onApply(source, result.model)
        setDraft(undefined)
      }}>Apply UVW Map</button>
      <button type="button" className={styles.button} onClick={() => setDraft(undefined)}>Cancel UVW Map</button>
    </div>}
  </section>
}
