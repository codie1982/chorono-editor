import { AmbientLight, Color, DirectionalLight, GridHelper, Group, LineLoop, LineBasicMaterial, BufferGeometry,
  OrthographicCamera, Plane, Raycaster, Scene, Vector2, Vector3 } from 'three'
import type { Matrix2D } from '../../geometry/Matrix2D'
import type { ModelResourceLookup } from '../../model3d/inspection/types'
import { ModelGpuSurface } from '../../model3d/render/ModelGpuSurface'
import type { Model3DData, Model3DResource, ModelPlacementView } from '../../model3d/types'
import type { ChronoScene } from '../../types'
import { gameTransformMatrix } from '../project'
import type { Level } from '../types'
import { GAME_MODEL_UNITS_PER_METRE as units } from './gameModelSources'

export const DEFAULT_GAME_SPATIAL_VIEW = { yaw: 0.64, elevation: 0.94, zoom: 1, x: 0, z: 0 }

const floor = new Plane(new Vector3(0, 1, 0))

interface ModelPlacement {
  readonly resource: Model3DResource
  readonly data: Model3DData
  readonly lookup: ModelResourceLookup
  readonly view: ModelPlacementView
  readonly group: Group
}

/** Embed the complete Game XY affine pose into the Y-up XZ floor. Preserves
 * reflections and parent shear without decomposing it into Euler rotations. */
export function setGameFloorMatrix(group: Group, world: Matrix2D): void {
  group.matrixAutoUpdate = false
  group.matrix.set(world.a, 0, world.c, world.e / units,
    0, 1, 0, 0, world.b, 0, world.d, world.f / units, 0, 0, 0, 1)
  group.matrixWorldNeedsUpdate = true
}

/** Owns one GPU Scene viewport. Model poses borrow project media and are
 * released on source change/removal. The floor and guides are editor-only. */
export class GameSpatialScene {
  private readonly surface = new ModelGpuSurface()
  private readonly scene = new Scene()
  private readonly actors = new Group()
  private readonly guides = new Group()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 4000)
  private readonly ray = new Raycaster()
  private readonly placements = new Map<string, ModelPlacement>()
  private grid?: GridHelper
  private gridKey = ''
  private readonly cornerGeometry = new BufferGeometry().setFromPoints([
    new Vector3(-0.5, 0, -0.5), new Vector3(-0.5, 0, 0.5), new Vector3(0.5, 0, 0.5), new Vector3(0.5, 0, -0.5),
  ])
  private readonly outline = new LineBasicMaterial({ color: '#7fb8f1', depthTest: false })
  private readonly collider = new LineBasicMaterial({ color: '#87a6e8', depthTest: false })
  private readonly trigger = new LineBasicMaterial({ color: '#43cbb2', depthTest: false })

  constructor() {
    this.scene.background = new Color('#111b2b')
    const key = new DirectionalLight(0xffebd7, 2.4)
    key.position.set(-4, 9, 5)
    this.scene.add(this.actors, this.guides, new AmbientLight(0xffffff, 1.1), key)
  }

  /** Update resolved world-space Actor poses and model revisions, returning failed or
   * pending model IDs for the viewport status. Media stays in the caller. */
  sync(level: Level, visuals: ReadonlyMap<string, ChronoScene>, lookup: ModelResourceLookup, selected: ReadonlySet<string>, showColliders: boolean) {
    const used = new Set<string>()
    const missing: string[] = []
    const pending: string[] = []
    this.guides.clear()
    for (const actor of level.entities) {
      const matrix = gameTransformMatrix(actor.transform)
      const visual = actor.components.find(component => component.type === 'visual2d')
      const data = visual?.model ? visuals.get(visual.compositionId)?.layers[0]?.model3d : undefined
      const model = data && lookup(data.assetId)
      let current = this.placements.get(actor.id)
      if (model && data && current?.data === data && current.resource === model && current.lookup === lookup) {
        used.add(actor.id)
      } else if (model?.createPlacement && data) {
        this.release(actor.id)
        try {
          const view = model.createPlacement(data, lookup)
          const group = new Group()
          group.userData.gameActorId = actor.id
          group.add(view.root)
          this.actors.add(group)
          current = { resource: model, data, lookup, view, group }
          this.placements.set(actor.id, current)
          used.add(actor.id)
        } catch (error) {
          missing.push(`${actor.name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      } else if (visual?.model) {
        if (data) pending.push(data.assetId)
        else missing.push(`${actor.name}: linked model unavailable.`)
      }
      if (used.has(actor.id) && current) setGameFloorMatrix(current.group, matrix)
      if (selected.has(actor.id) || !used.has(actor.id)) this.addGuide(matrix, selected.has(actor.id) ? 45 : 20, selected.has(actor.id) ? 45 : 20, this.outline)
      if (showColliders) for (const component of actor.components) {
        if (component.type === 'boxCollider2d' || component.type === 'trigger2d')
          this.addGuide(matrix, component.width, component.height, component.type === 'trigger2d' ? this.trigger : this.collider)
      }
    }
    for (const id of Array.from(this.placements.keys())) if (!used.has(id)) this.release(id)
    return { missing, pending }
  }

  /** Draw at backing pixel size. Camera azimuth/elevation are radians, pan
   * offsets are metres, and fit uses the authored level footprint. */
  draw(width: number, height: number, level: Pick<Level, 'width' | 'height'>, view: typeof DEFAULT_GAME_SPATIAL_VIEW, showGrid: boolean): HTMLCanvasElement {
    const aspect = width / height
    const halfHeight = Math.max(level.width / aspect, level.height) / units * 0.67 / view.zoom
    this.camera.left = -halfHeight * aspect; this.camera.right = halfHeight * aspect
    this.camera.top = halfHeight; this.camera.bottom = -halfHeight
    const target = new Vector3(level.width / units / 2 + view.x, 0, level.height / units / 2 + view.z)
    const orbit = Math.max(level.width, level.height) / units + 6
    this.camera.position.copy(target).add(new Vector3(Math.sin(view.yaw) * Math.cos(view.elevation), Math.sin(view.elevation),
      Math.cos(view.yaw) * Math.cos(view.elevation)).multiplyScalar(orbit))
    this.camera.lookAt(target)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld(true)
    const gridKey = `${level.width}/${level.height}`
    if (!this.grid || this.gridKey !== gridKey) {
      this.disposeGrid()
      const span = Math.max(level.width, level.height) / units
      this.grid = new GridHelper(span, Math.max(2, Math.min(128, Math.round(span))), 0x456487, 0x273c52)
      this.grid.position.set(level.width / units / 2, -0.008, level.height / units / 2)
      this.gridKey = gridKey
      this.scene.add(this.grid)
    }
    this.grid.visible = showGrid
    return this.surface.draw(width, height, 1, true, (renderer, studio) => {
      this.scene.environment = studio ?? null
      renderer.render(this.scene, this.camera)
    })
  }

  /** Invert screen fractions onto the same planar Game floor used by colliders. */
  floorPoint(x: number, y: number) {
    const hit = this.rayAt(x, y).ray.intersectPlane(floor, new Vector3())
    return hit && { x: hit.x * units, y: hit.z * units }
  }

  /** Return the closest visible model, respecting the shared depth order. */
  pick(x: number, y: number): string | undefined {
    for (const hit of this.rayAt(x, y).intersectObject(this.actors)) {
      let node = hit.object
      while (node.parent && node.visible && node.parent !== this.actors) node = node.parent
      if (node.parent === this.actors && node.visible) return node.userData.gameActorId
    }
  }

  /** Release draw resources and any revision-specific Modeling poses. */
  dispose(): void {
    for (const id of Array.from(this.placements.keys())) this.release(id)
    this.disposeGrid()
    this.guides.clear(); this.cornerGeometry.dispose(); this.outline.dispose(); this.collider.dispose(); this.trigger.dispose()
    this.surface.dispose()
  }

  /** Convert unit-square DOM fractions to the camera's normalized ray. */
  private rayAt(x: number, y: number) {
    this.ray.setFromCamera(new Vector2(2 * x - 1, 1 - 2 * y), this.camera)
    return this.ray
  }

  /** Outline one local shape on the floor in design units. */
  private addGuide(matrix: Matrix2D, width: number, depth: number, material: LineBasicMaterial) {
    const group = new Group()
    setGameFloorMatrix(group, matrix)
    const outline = new LineLoop(this.cornerGeometry, material)
    outline.position.y = 0.012
    outline.scale.set(width / units, 1, depth / units)
    outline.renderOrder = 1
    group.add(outline)
    this.guides.add(group)
  }

  /** Release the pose before forgetting its borrowed source revision. */
  private release(id: string) {
    const previous = this.placements.get(id)
    if (!previous) return
    previous.view.dispose()
    previous.group.removeFromParent()
    this.placements.delete(id)
  }

  private disposeGrid() {
    this.grid?.removeFromParent()
    this.grid?.dispose()
  }
}
