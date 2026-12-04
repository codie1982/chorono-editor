import { validateFractureAuthoredPublication } from '@/lib/fracture/FractureAuthoredLineage'
import {
  isCurrentFractureGeometry,
  type FractureGeometryPreview,
  type FractureGeometrySettings,
} from '@/lib/fracture/FractureGeometryAuthoring'
import { FractureRegionLayerFactory } from '@/lib/fracture/FractureRegionLayerFactory'
import { fractureMaskAssetRevision } from '@/lib/fracture/FractureMaskMapSettings'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from './commands-keyframe'

/** Publish the exact static Preview manifest, without running a solver or
 * assigning Timeline membership or tracks. The source remains in its original
 * hierarchy, hidden while its group occupies the same visual stacking slot.
 * Apply validates current provenance and rejects partial or duplicate output.
 * Undo restores the previous layers and fracture/physics envelope exactly. */
export function makeApplyFractureGeometryCmd(preview: FractureGeometryPreview, currentSettings: FractureGeometrySettings): EditorCommand {
  const { generation } = preview
  const groupId = generation.generationId + '-group'
  let before: Pick<ChronoScene, 'layers' | 'physics'> | undefined
  let hadPhysics = false
  return {
    label: 'Apply Fracture',
    execute(scene: ChronoScene): ChronoScene {
      const provenance = generation.geometryAuthoring
      const distribution = preview.settings.distribution
      const mask = preview.settings.maskMap
      const maskProvenance = mask ? { ...mask, assetRevision: fractureMaskAssetRevision(scene.assets, mask.assetId) } : null
      const cellCount = mask || preview.settings.splineGuide?.mode === 'cut' ? generation.fragments.length
        : preview.settings.pattern ? generation.seeds.length
        : distribution?.sizing === 'targetSize' ? preview.distributionDiagnostics?.siteCount : preview.settings.fragmentCount
      if (provenance?.sourceFingerprint !== preview.sourceFingerprint
        || provenance.minimumAreaRatio !== preview.settings.minimumAreaRatio
        || canonicalJson(provenance.distribution ?? null) !== canonicalJson(distribution ?? null)
        || canonicalJson(provenance.splineGuide ?? null) !== canonicalJson(preview.settings.splineGuide ?? null)
        || canonicalJson(provenance.pattern ?? null) !== canonicalJson(preview.settings.pattern ?? null)
        || canonicalJson(provenance.maskMap ?? null) !== canonicalJson(maskProvenance)
        || generation.rootSeed !== preview.settings.seed || generation.requestedFragmentCount !== cellCount
        || generation.source.ownerId !== currentSettings.sourceLayerId
        || !isCurrentFractureGeometry(scene, currentSettings, preview)) {
        throw new Error('Fracture source or settings changed. Prepare a new preview.')
      }
      const generations = scene.physics?.fractureGenerations ?? []
      validateFractureAuthoredPublication(generations, generation, preview.lineageCapture)
      const generatedIds = new Set([groupId, ...generation.fragments.map(fragment => fragment.id)])
      if (generations.length >= 128) throw new Error('The scene fracture generation limit is reached.')
      if (generations.some(item => item.generationId === generation.generationId)
        || scene.layers.some(layer => generatedIds.has(layer.id))) throw new Error('This fracture generation already exists.')
      const index = scene.layers.findIndex(layer => layer.id === currentSettings.sourceLayerId)
      const source = scene.layers[index]
      const group: Layer = {
        id: groupId, name: source.name + ' · Fracture', type: 'group', mode: '2danimation',
        parentId: source.parentId, transform: { ...source.transform }, opacity: 1, solo: source.solo,
        startMs: source.startMs, endMs: source.endMs,
      }
      const fragments = new FractureRegionLayerFactory().createGeometryLayers(scene, source, generation, groupId)
      before = { layers: scene.layers, physics: scene.physics }
      hadPhysics = Object.hasOwn(scene, 'physics')
      return {
        ...scene,
        layers: [...scene.layers.slice(0, index), { ...source, hidden: true }, group, ...fragments, ...scene.layers.slice(index + 1)],
        physics: { ...scene.physics, schemaVersion: 1, rigidBakes: scene.physics?.rigidBakes ?? [],
          fractureGenerations: [...generations, generation] },
      }
    },
    undo(scene: ChronoScene): ChronoScene {
      if (!before) return scene
      const restored = { ...scene, ...before }
      if (!hadPhysics) delete restored.physics
      return restored
    },
  }
}
