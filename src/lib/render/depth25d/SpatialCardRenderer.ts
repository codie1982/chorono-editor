import type { Matrix2D } from '../../geometry/Matrix2D'
import type { PathBounds } from '../../geometry/computePathBounds'
import type { SpatialMeshDrawPlan } from './SpatialMeshGeometry'
import { hasSpatialMesh } from '../../mesh2d/spatial25d/validation'
import { spatialMeshBounds } from '../../mesh2d/spatial25d/projection'
import { planSpatialMeshDraw,acquireSpatialMeshDraw } from './SpatialMeshGeometry'
import type { AssetElementMap } from '../../asset/visual/AssetElementMap'
import { Camera, CanvasTexture, DoubleSide, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, NoToneMapping, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import type { ChronoScene, Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { createLayerWorldBoundsResolver } from '../../geometry/resolveLayerWorldBounds'
import { depth25DInspectionScene } from '../../depth25d/authoringView'
import { spatialFrame } from './SpatialFrameAdapter'
import { spatialCards } from './SpatialCards'
import { renderSurfacePool, type CanvasSurfaceProvider } from '../resources/CanvasSurfacePool'
import { GpuStorageOwner, gpuStorageAllocator, gpuColorBytes } from '../gpu/resources'
import { LayerIndex } from '../../scene/LayerIndex'
import { planLayerSurfaceRegion } from '../resources/planLayerSurfaceRegion'
import { rendererRegistry } from '../../registry'
import { effectRegistry } from '../../effects'

interface SpatialDrawPlan {layer:Layer;opacity:number;world:Matrix2D;bounds:PathBounds;width:number;height:number;spatial?:SpatialMeshDrawPlan}

/** Independent 2.5D backend: native appearance becomes raster cards; explicit
 * spatial meshes use the shared UV placement on actual XYZ triangles.
 * Owns one bounded WebGL workspace; frame meshes/textures and Canvas leases are
 * released synchronously. No ModelComposition/3D workspace dependency. Alpha
 * uses ordinary sorted blending, not order-independent transparency; opaque
 * intersections use depth testing. Hardware absence/admission errors propagate.
 * Source data stays immutable and carries no GPU handles. */
export class SpatialCardRenderer {
  private readonly contextLost = (event:Event) => { event.preventDefault(); this.storage.clear() }
  private renderer?: WebGLRenderer
  private readonly storage = new GpuStorageOwner(gpuStorageAllocator, () => {
    this.renderer?.domElement.removeEventListener('webglcontextlost',this.contextLost); this.renderer?.dispose(); this.renderer?.forceContextLoss(); this.renderer = undefined
  })
  /** Borrow the host's surface allocator; GPU storage remains owned here. */
  constructor(private readonly surfaces:CanvasSurfaceProvider=renderSurfacePool) {}
  /** Draw at the caller's backing scale, then copy into its existing Canvas2D
   * transform. The callback paints one unprojected layer using the old renderer.
   * Scratch and GPU dimensions are admitted before allocation; no quality fallback. */
  draw(ctx: CanvasRenderingContext2D, scene: ChronoScene, overrides: OverrideMap, timeMs: number,
    paint: (ctx: CanvasRenderingContext2D, layer: Layer, flat: ChronoScene) => void, assets:AssetElementMap=new Map()): void {
    const frame = spatialFrame(scene,overrides,timeMs)!
    const flat = depth25DInspectionScene(scene,'flat2d'), index = new LayerIndex(flat.layers)
    const boundsFor = createLayerWorldBoundsResolver(flat,timeMs,overrides)
    const cards = spatialCards(scene,overrides,timeMs)
    const scale = Math.max(1,Math.hypot(ctx.getTransform().a,ctx.getTransform().b),Math.hypot(ctx.getTransform().c,ctx.getTransform().d))
    const width = Math.ceil(scene.composition.width*scale), height = Math.ceil(scene.composition.height*scale)
    const plans = cards.flatMap<SpatialDrawPlan>(card => {
      if(card.layer.type==='group'&&!index.childrenOf(card.layer.id).length)return []
      if(hasSpatialMesh(card.layer)){
        const visible=spatialMeshBounds(frame,card.layer);if(!visible)return []
        const spatial=planSpatialMeshDraw(card.layer,assets)
        return [{...card,world:resolvePlanarLayerWorldMatrix(card.layer,flat,timeMs,overrides),bounds:visible,width:spatial.width,height:spatial.height,spatial}]
      }
      const world=resolvePlanarLayerWorldMatrix(card.layer,flat,timeMs,overrides)
      if(Math.abs(world.determinant())<1e-9)return []
      // The certified planner supplies effect/stroke halos without artboard clipping.
      const certified=planLayerSurfaceRegion({layer:card.layer,scene:flat,index,overrides,timeMs,context:ctx,
        find:l=>rendererRegistry.find(l),effects:effectRegistry,unclipped:true})
      const geometry=boundsFor(card.layer)
      const b=certified ?? (geometry ? {x:Math.min(0,geometry.x)-2,y:Math.min(0,geometry.y)-2,
        width:Math.max(scene.composition.width,geometry.x+geometry.width)-Math.min(0,geometry.x)+4,
        height:Math.max(scene.composition.height,geometry.y+geometry.height)-Math.min(0,geometry.y)+4}:{x:0,y:0,width:scene.composition.width,height:scene.composition.height})
      const inverse=world.invert()
      const visible=frame.bounds(card.layer,[{x:b.x,y:b.y},{x:b.x+b.width,y:b.y},{x:b.x+b.width,y:b.y+b.height},{x:b.x,y:b.y+b.height}].map(p=>inverse.applyToPoint(p)))
      return visible ? [{...card,world,bounds:b,width:Math.ceil(b.width*scale),height:Math.ceil(b.height*scale),spatial:undefined}] : []
    })
    const bytes=gpuColorBytes(width,height)*3+plans.reduce((sum,p)=>sum+(p.spatial?.bytes??gpuColorBytes(p.width,p.height)),0)
    this.storage.prepare(bytes,()=>{
      if(!this.renderer){this.renderer=new WebGLRenderer({alpha:true,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:false});this.renderer.domElement.addEventListener('webglcontextlost',this.contextLost)}
      const max=this.renderer.capabilities.maxTextureSize
      if([width,height,...plans.flatMap(p=>[p.width,p.height])].some(value=>value>max))throw new RangeError('Perspective backing exceeds the GPU maximum texture size.')
      this.renderer.setSize(width,height,false)
      this.renderer.outputColorSpace=SRGBColorSpace;this.renderer.toneMapping=NoToneMapping
    })
    const renderer=this.renderer!, stage=new Scene(), camera=new Camera()
    camera.matrixAutoUpdate=false;camera.matrix.copy(frame.cameraWorld);camera.matrixWorld.copy(frame.cameraWorld);camera.matrixWorldInverse.copy(frame.view)
    camera.projectionMatrix.copy(frame.projection);camera.projectionMatrixInverse.copy(frame.projection).invert()
    const release: (()=>void)[]=[]
    try {
      for(const plan of plans){
        if(plan.spatial){
          const draw=acquireSpatialMeshDraw(plan.spatial,overrides,this.surfaces);release.push(draw.dispose)
          const mesh=new Mesh(draw.geometry,draw.material);mesh.matrixAutoUpdate=false;mesh.matrix.copy(frame.model(plan.layer))
          mesh.renderOrder=-(frame.project(plan.layer,{x:plan.layer.transform.anchorX,y:plan.layer.transform.anchorY})?.z??frame.cameraModel(plan.layer).elements[14]);stage.add(mesh)
          continue
        }
        const surface=this.surfaces.acquire(plan.width,plan.height);release.push(()=>surface.release())
        const c=surface.context,b=plan.bounds
        c.clearRect(0,0,plan.width,plan.height);c.setTransform(scale,0,0,scale,-b.x*scale,-b.y*scale)
        const parent=plan.layer.parentId?index.get(plan.layer.parentId):undefined
        if(parent){const m=resolvePlanarLayerWorldMatrix(parent,flat,timeMs,overrides);c.transform(m.a,m.b,m.c,m.d,m.e,m.f)}
        c.globalAlpha=plan.opacity;paint(c,plan.layer,flat)
        const texture=new CanvasTexture(surface.canvas);release.push(()=>texture.dispose());texture.colorSpace=SRGBColorSpace;texture.minFilter=LinearFilter;texture.magFilter=LinearFilter;texture.generateMipmaps=false
        const geometry=new PlaneGeometry(b.width,b.height);release.push(()=>geometry.dispose())
        // PlaneGeometry UVs have top at +Y. Flip geometry Y for our y-down domain.
        geometry.scale(1,-1,1)
        const material=new MeshBasicMaterial({map:texture,transparent:true,side:DoubleSide,alphaTest:0.001,depthWrite:true})
        release.push(()=>material.dispose())
        const mesh=new Mesh(geometry,material);mesh.matrixAutoUpdate=false
        const m=plan.world.invert(), inversePlanar=new Matrix4().set(m.a,m.c,0,m.e,m.b,m.d,0,m.f,0,0,1,0,0,0,0,1)
        mesh.matrix.copy(frame.model(plan.layer)).multiply(inversePlanar).multiply(new Matrix4().makeTranslation(b.x+b.width/2,b.y+b.height/2,0))
        mesh.renderOrder=-(frame.project(plan.layer,{x:plan.layer.transform.anchorX,y:plan.layer.transform.anchorY})?.z??frame.cameraModel(plan.layer).elements[14]);stage.add(mesh)
      }
      renderer.setClearColor(0,0);renderer.clear();renderer.render(stage,camera)
      ctx.drawImage(renderer.domElement,0,0,scene.composition.width,scene.composition.height)
    } finally {for(const dispose of release.reverse())dispose()}
  }
  /** Explicit host shutdown; idle/pressure cleanup also runs through the owner. */
  dispose(): void {this.storage.clear()}
}
