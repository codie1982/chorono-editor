'use client'

import { GameActorParameters } from './GameActorParameters'

import { GAME_TRANSFORM_FIELDS, GAME_TRANSFORM_FIELD_IDS } from '@/lib/game/componentRegistry'
import { reparentGameEntity } from '@/lib/game/project'
import { planGameSceneTransform } from '@/lib/game/sceneTransforms'
import type { GameModelLink, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { resolveGameModel } from '@/lib/game/model/gameModelSources'
import type { ProjectModelScene } from '@/lib/model3d/source/projectModelScenes'
import type { Asset, ChronoScene } from '@/lib/types'
import { GameAnimationControllerFields } from './GameAnimationControllerFields'
import type { GameAnimationDocumentRequest } from './GameAnimationDocument'
import type { OpenGameBehaviorDocument } from './GameBehaviorDocument'
import { GameBehaviorFields } from './GameBehaviorFields'
import { GameCameraInspector } from './GameCameraInspector'
import { GameCollisionControl } from './GameCollisionEditor'
import { GameIKControl } from './GameIKEditor'
import { GameDefinitionFields } from './GameDefinitionFields'
import { GameDefinitionInspector } from './GameDefinitionInspector'
import { GameComponentWorkshop } from './GameComponentWorkshop'
import { NameField, NumberField } from './GameInspectorInputs'
import { GameLevelDetails } from './GameLevelDetails'
import { GameMultiActorInspector } from './GameMultiActorInspector'
import { GameParticleEmitterFields } from './GameParticleEmitterFields'
import { GamePrefabFields } from './GamePrefabFields'
import { GameSceneModuleFields } from './GameSceneModuleFields'
import { GameVariantFields } from './GameVariantFields'
import type { GameVisualRenderer } from './GameViewport'
import { GAME_LEVEL_SIZE, type GameCompositionOption, type GameSourceEdit } from './gameAuthoring'
import type { GameDefinitionInspection } from './gameInspection'
import styles from './gameWorkspace.module.css'

/** Route level, camera, source, singleton and group contexts to their Inspector. */
export function GameInspector({ source, level, entity, selectedEntityIds, resolvedEntity, definitionInspection, definitionFocus,
  initialComponentId, initialComponentRole, focusActorComponent, cameraSelected, cameraActors, spawnSelectedId, display, disabled, compositions, renderVisual,
  compositionSources, onOpenComposition, onOpenEmitterSource, onRelinkEmitter, onOpenMotionLayer, textureAssets, onOpenTexture, modelScenes, onOpenModel,
  onCreateComposition, onOpenBehavior, onOpenAnimationController, canCreateAnimationController,
  onEdit, onEditLevel, onEditEntity, onSelectCamera, onCreateCamera,
  onSelectLevel, onComponentSelect, onDefinitionComponentSelect, onOpenDefinition, onCloseDefinition,
  onCreatePrefab, onOpenPrefabSource, onCreateTileMap, onOpenTileMap }: {
  source: GameProjectSourceV1; level: Level; entity?: SceneEntity; selectedEntityIds?: readonly string[]; resolvedEntity?: SceneEntity
  definitionInspection?: GameDefinitionInspection; definitionFocus: number
  initialComponentId?: string; initialComponentRole?: string; focusActorComponent: boolean
  cameraSelected: boolean; cameraActors?: readonly SceneEntity[]; display: { width: number; height: number }
  spawnSelectedId?: string
  disabled: boolean; compositions: readonly GameCompositionOption[]
  compositionSources?: ReadonlyMap<string, ChronoScene>
  renderVisual?: GameVisualRenderer
  onOpenComposition(id: string): void
  onOpenEmitterSource?(compositionId: string, layerId: string): void
  onOpenMotionLayer?(compositionId: string, layerId: string): void
  textureAssets?: readonly Asset[]
  onOpenTexture?(asset: Asset): void
  modelScenes?: readonly ProjectModelScene[]
  onOpenModel?(link: GameModelLink): void
  onRelinkEmitter?(actorId: string, compositionId: string, emitterLayerId: string): void
  onCreateComposition?(): void
  onOpenBehavior: OpenGameBehaviorDocument
  onOpenAnimationController?(request: GameAnimationDocumentRequest): void
  canCreateAnimationController?: boolean
  onEdit: GameSourceEdit
  onEditLevel(label: string, edit: (level: Level) => Level): boolean | void
  onEditEntity(id: string, label: string, edit: (entity: SceneEntity) => SceneEntity): void
  onSelectCamera(): void
  onCreateCamera(): void
  onSelectLevel(): void
  onComponentSelect(id: string, role: string): void
  onDefinitionComponentSelect(id: string): void
  onOpenDefinition(id: string, componentId?: string): void
  onCloseDefinition(): void
  onCreatePrefab?(): void
  onOpenPrefabSource?(id: string): boolean
  onCreateTileMap?(): void
  onOpenTileMap?(id: string): void
}) {
  if (definitionInspection) return <GameDefinitionInspector key={definitionInspection.id} source={source} inspection={definitionInspection}
    focusRequest={definitionFocus} hasActor={!!entity} disabled={disabled} compositions={compositions}
    renderVisual={renderVisual} onEdit={onEdit} onOpenComposition={onOpenComposition} onCreateComposition={onCreateComposition}
    onComponentSelect={onDefinitionComponentSelect} onBack={onCloseDefinition} />
  if (cameraSelected && level.camera2d) return <GameCameraInspector level={level} actors={cameraActors} display={display} disabled={disabled}
    onEditLevel={onEditLevel} onBack={onSelectLevel} />
  if (spawnSelectedId && level.spawns.some(spawn => spawn.id === spawnSelectedId)) {
    return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
      <h2 className={styles.dockTitle}>Inspector <small>Spawn point</small></h2>
      <div className={styles.dockContent} key={spawnSelectedId}>
        <GameLevelDetails source={source} level={level} spawnSelectedId={spawnSelectedId} disabled={disabled} onEdit={onEdit} onEditLevel={onEditLevel} />
        <div className={`${styles.groupActions} ${styles.levelDetailsActions}`}>
          <button type="button" className="desktop-project-button" disabled={disabled} onClick={onSelectLevel}>Level properties</button>
        </div>
      </div>
    </aside>
  }
  if (!entity) return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 className={styles.dockTitle}>Inspector <small>Level source</small></h2>
    <div className={styles.dockContent} key={level.id}>
      <fieldset className={styles.fields}>
        <legend>Level</legend>
        <NameField label="Level name" disabled={disabled} value={level.name} onChange={name => onEditLevel('Rename level', current => ({ ...current, name }))} />
        <NumberField label="Level width" disabled={disabled} value={level.width} min={1} resetValue={GAME_LEVEL_SIZE.width}
          onChange={width => onEditLevel('Set level width', current => ({ ...current, width }))} />
        <NumberField label="Level height" disabled={disabled} value={level.height} min={1} resetValue={GAME_LEVEL_SIZE.height}
          onChange={height => onEditLevel('Set level height', current => ({ ...current, height }))} />
        <NumberField label="Starting health" disabled={disabled} value={level.initialHealth ?? 100} min={0} max={100} resetValue={100}
          onChange={initialHealth => onEditLevel('Set starting health', current => ({ ...current, initialHealth }))} />
        <label className={styles.field}><span>Level HUD</span>
          <select className={styles.input} aria-label="Level HUD" disabled={disabled} value={level.hudScreenId ?? ''} onChange={event => {
            const hudScreenId = event.currentTarget.value || undefined
            onEditLevel('Set Level HUD', current => current.hudScreenId === hudScreenId ? current : { ...current, hudScreenId })
          }}>
            <option value="">Use Game default</option>
            {level.hudScreenId && !source.uiScreens?.some(item => item.id === level.hudScreenId && item.role === 'hud')
              && <option value={level.hudScreenId} disabled>Unavailable · {level.hudScreenId}</option>}
            {source.uiScreens?.filter(screen => screen.role === 'hud').map(screen =>
              <option key={screen.id} value={screen.id}>{screen.name}</option>)}
          </select>
        </label>
      </fieldset>
      <fieldset className={styles.fields}>
        <legend>Game camera</legend>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={level.camera2d ? onSelectCamera : onCreateCamera}>
          {level.camera2d ? 'Edit Camera2D' : 'Add Camera2D'}
        </button>
      </fieldset>
      <GameLevelDetails source={source} level={level} disabled={disabled} onEdit={onEdit} onEditLevel={onEditLevel} />
      {onCreateTileMap && <fieldset className={styles.fields}>
        <legend>TileMaps</legend>
        {(level.tileMaps ?? []).map(map => <button type="button" key={map.id} className="desktop-project-button" disabled={disabled}
          onClick={() => onOpenTileMap?.(map.id)}>{map.name}</button>)}
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={onCreateTileMap}>Create TileMap…</button>
      </fieldset>}
      <GameSceneModuleFields source={source} level={level} compositions={compositions} disabled={disabled} onEdit={onEdit} />
      <GameVariantFields source={source} level={level} compositions={compositions} disabled={disabled} onEdit={onEdit} />
    </div>
  </aside>

  if (selectedEntityIds && selectedEntityIds.length > 1) return <GameMultiActorInspector
    key={JSON.stringify([level.id, entity.id, selectedEntityIds])}
    source={source} level={level} primary={entity} selectedIds={selectedEntityIds}
    disabled={disabled} focusHeading={focusActorComponent} onEdit={onEdit} />

  /** Exclude descendants from the parent choices. Shared source validation still checks all changes. */
  const isValidParent = (candidate: SceneEntity) => {
    const ancestry = new Set([entity.id])
    let current: SceneEntity | undefined = candidate
    while (current) {
      if (ancestry.has(current.id)) return false
      ancestry.add(current.id)
      current = level.entities.find(item => item.id === current?.parentId)
    }
    return true
  }
  /** Route an absolute Inspector field through the same checked pose command
   * as Scene gestures. Read other fields from the current project owner. */
  const changeTransform = (field: keyof SceneEntity['transform'], value: number) => onEdit(`Set ${field}`, current => {
    const actor = current?.levels.find(candidate => candidate.id === level.id)?.entities.find(item => item.id === entity.id)
    if (!current || !actor) throw new Error('The Actor is no longer available.')
    return planGameSceneTransform(current, level.id, actor.id,
      { kind: 'pose', transform: { ...actor.transform, [field]: value } }).source
  })
  const emitterVisual = (resolvedEntity ?? entity).components.find(component => component.type === 'visual2d' && component.emitterLayerId)
  const motionVisual = (resolvedEntity ?? entity).components.find(component => component.type === 'visual2d' && component.sourceLayerId)
  const motionLayerId = motionVisual?.type === 'visual2d' ? motionVisual.sourceLayerId : undefined
  const motionSource = motionVisual?.type === 'visual2d' ? compositionSources?.get(motionVisual.compositionId) : undefined
  const spriteVisual = (resolvedEntity ?? entity).components.find(component => component.type === 'visual2d' && component.sprite)
  const sprite = spriteVisual?.type === 'visual2d' ? spriteVisual.sprite : undefined
  const texture = sprite && textureAssets?.find(asset => asset.id === sprite.assetId && asset.type === 'image')
  const modelVisual = (resolvedEntity ?? entity).components.find(component => component.type === 'visual2d' && component.model)
  const model = modelVisual?.type === 'visual2d' ? modelVisual.model : undefined
  const modelSource = model && resolveGameModel(modelScenes ?? [], model)

  return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 className={styles.dockTitle}>Inspector <small>{entity.assemblyMember ? 'Assembly member' : 'Scene instance'}</small></h2>
    <div className={styles.dockContent} key={`${level.id}/${entity.id}`}>
      <fieldset className={styles.fields}>
        <legend>Scene object · Transform 2D</legend>
        <NameField label="Object name" disabled={disabled} value={entity.name}
          onChange={name => onEditEntity(entity.id, 'Rename object', current => ({ ...current, name }))} />
        <label className={styles.field}>
          <span>Parent</span>
          <select className={styles.input} value={entity.parentId ?? ''} disabled={disabled || !!entity.assemblyMember}
            title={entity.assemblyMember ? 'Change member parents in Object Workshop.' : undefined} onChange={event => {
            const parentId = event.currentTarget.value || undefined
            onEditLevel('Reparent object', current => reparentGameEntity(current, entity.id, parentId))
          }}>
            <option value="">Level</option>
            {entity.parentId && !level.entities.some(item => item.id === entity.parentId) && <option value={entity.parentId}>Missing parent</option>}
            {level.entities.filter(isValidParent).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {GAME_TRANSFORM_FIELD_IDS.map(field => {
          const spec = GAME_TRANSFORM_FIELDS[field]
          return <NumberField key={field} label={spec.label} unit={spec.unit} disabled={disabled} value={entity.transform[field]}
            min={spec.min} max={spec.max} step={spec.step} resetValue={spec.defaultValue} onChange={value => changeTransform(field, value)} />
        })}
      </fieldset>
      {emitterVisual?.type === 'visual2d' && emitterVisual.emitterLayerId && <GameParticleEmitterFields
        visual={{ ...emitterVisual, emitterLayerId: emitterVisual.emitterLayerId }} sources={compositionSources} disabled={disabled}
        onOpen={onOpenEmitterSource ?? onOpenComposition}
        onRelink={onRelinkEmitter && (() => onRelinkEmitter(entity.id, emitterVisual.compositionId, emitterVisual.emitterLayerId!))} />}
      {motionVisual?.type === 'visual2d' && motionLayerId && <fieldset className={styles.fields}>
        <legend>Linked 2D Motion layer</legend>
        <span>{motionSource?.composition.id ?? motionVisual.compositionId} / {motionSource?.layers.find(layer => layer.id === motionLayerId)?.name ?? motionLayerId}</span>
        {onOpenMotionLayer && <button type="button" className="desktop-project-button" disabled={disabled || !motionSource}
          onClick={() => onOpenMotionLayer(motionVisual.compositionId, motionLayerId)}>Open 2D Source</button>}
      </fieldset>}
      {sprite && <fieldset className={styles.fields}>
        <legend>Sprite texture</legend>
        <span>{texture?.name ?? `Missing texture · ${sprite.assetId}`}</span>
        {texture && onOpenTexture && <button type="button" className="desktop-project-button" disabled={disabled}
          onClick={() => onOpenTexture(texture)}>Open in Texture Edit</button>}
      </fieldset>}
      {model && <fieldset className={styles.fields}>
        <legend>Linked 3D model</legend>
        <span>{modelSource?.name ?? `Missing model · ${model.sceneId}${model.part ? '/' + model.part.id : ''}`}</span>
        {modelSource && onOpenModel && <button type="button" className="desktop-project-button" disabled={disabled}
          onClick={() => onOpenModel(model)}>Open in 3D Modeling</button>}
      </fieldset>}
      <GameDefinitionFields source={source} level={level} entity={entity} disabled={disabled} onEdit={onEdit}
        onOpenDefinition={onOpenDefinition} />
      <GamePrefabFields source={source} level={level} entity={entity} disabled={disabled} onEdit={onEdit}
        onCreatePrefab={onCreatePrefab} onOpenPrefabSource={onOpenPrefabSource} />
      <GameActorParameters source={source} level={level} actor={entity} disabled={disabled} onEdit={onEdit} />
      <fieldset className={styles.fields}>
        <legend>Collision</legend>
        <GameCollisionControl source={source} levelId={level.id} actor={entity} disabled={disabled}
          compositions={compositions} renderVisual={renderVisual} onEdit={onEdit} />
      </fieldset>
      <GameSceneModuleFields source={source} level={level} entity={entity} compositions={compositions} disabled={disabled} onEdit={onEdit} />
      <GameComponentWorkshop source={source} level={level} entity={entity} disabled={disabled} compositions={compositions}
        onOpenComposition={onOpenComposition} onCreateComposition={onCreateComposition} onEdit={onEdit}
        onOpenDefinition={onOpenDefinition} initialComponentId={initialComponentId} initialComponentRole={initialComponentRole}
        focusInitialComponent={focusActorComponent}
        onComponentSelect={onComponentSelect} />
      {onOpenAnimationController && <GameAnimationControllerFields project={source} level={level} actor={entity}
        compositions={compositionSources} onEdit={onEdit} onOpen={onOpenAnimationController} canCreate={canCreateAnimationController}
        disabled={disabled} />}
      <GameIKControl project={source} level={level} actor={entity} compositions={compositionSources}
        disabled={disabled} onEdit={onEdit} onOpenComposition={onOpenComposition} />
      <GameBehaviorFields source={source} level={level} entity={entity} resolvedEntity={resolvedEntity ?? entity}
        disabled={disabled} onEdit={onEdit} onOpenBehavior={onOpenBehavior} />
    </div>
  </aside>
}
