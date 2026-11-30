import { sampleSpatialScalar } from './LayerDepth'
import { Matrix3, Matrix4, Vector3, Ray } from 'three'
import type { ChronoScene, Layer, Transform } from '../types'
import { type OverrideMap } from '../evaluator'
import { LayerIndex } from '../scene/LayerIndex'
import type { PathBounds } from '../geometry/computePathBounds'

/** Explicit v2 capability; v1 keeps its existing affine renderer/serialized data. */
export function hasSpatial25D(scene: ChronoScene): boolean { return !!scene.composition?.depth25d?.enabled && scene.composition.depth25d.schemaVersion === 2 }
export type SpatialPoint = { x: number; y: number; z: number }

/** Pure card-space model/view/projection. Px, x right/y down/z away; clockwise
 * planar Z rotation is preserved. Local order T(pivot,z) Rz Ry Rx Sxy T(-pivot).
 * Camera optical offsets are independent of the legacy group TRS. Mutable memo
 * belongs to this immutable frame only; Three math objects hold no GPU resources. */
export class SpatialFrame {
  private readonly index: LayerIndex
  private readonly models = new Map<string, Matrix4>()
  readonly cameraWorld: Matrix4
  readonly view: Matrix4
  readonly projection: Matrix4
  readonly focal: number
  readonly near: number
  constructor(readonly scene: ChronoScene, private readonly overrides: OverrideMap, private readonly pose: (layer: Layer) => Transform) {
    this.index = new LayerIndex(scene.layers)
    const camera = this.index.get(scene.composition.depth25d!.cameraId)
    if (!camera?.camera25d) throw new Error('Spatial camera is missing.')
    const value = (key: string, fallback = 0) => sampleSpatialScalar(camera,overrides,key,fallback)
    this.focal = camera.camera25d.focalLength; this.near = camera.camera25d.near
    this.cameraWorld = new Matrix4().makeTranslation(scene.composition.width / 2 + value('camera25d.positionX', camera.camera25d.positionX),
      scene.composition.height / 2 + value('camera25d.positionY', camera.camera25d.positionY), value('depth25d.z', camera.depth25d?.z ?? -1000))
    this.rotate(this.cameraWorld, value('camera25d.rotationXDeg', camera.camera25d.rotationXDeg), value('camera25d.rotationYDeg', camera.camera25d.rotationYDeg), value('camera25d.rotationZDeg', camera.camera25d.rotationZDeg))
    this.view = this.cameraWorld.clone().invert()
    const far = 1e9, n = this.near, f = this.focal
    this.projection = new Matrix4().set(2*f/scene.composition.width,0,0,0, 0,-2*f/scene.composition.height,0,0,
      0,0,(far+n)/(far-n),-2*far*n/(far-n), 0,0,1,0)
  }
  /** Resolve local-to-world 4x4 with bounded cycle detection. Borrowed result. */
  model(layer: Layer): Matrix4 {
    const chain: Layer[] = [], seen = new Set<string>()
    let item: Layer | undefined = layer
    while (item && !this.models.has(item.id)) {
      if (seen.has(item.id)) throw new Error('Cyclic spatial hierarchy.')
      seen.add(item.id); chain.push(item); item = item.parentId ? this.index.get(item.parentId) : undefined
    }
    let matrix = item ? this.models.get(item.id)! : new Matrix4()
    for (let i = chain.length-1; i >= 0; i--) {
      const current = chain[i], t = this.pose(current)
      const v = (key: 'z' | 'tiltXDeg' | 'tiltYDeg') => sampleSpatialScalar(current,this.overrides,'depth25d.'+key,current.depth25d?.[key]??0)
      const local = new Matrix4().makeTranslation(t.x+t.anchorX,t.y+t.anchorY,v('z'))
      this.rotate(local,v('tiltXDeg'),v('tiltYDeg'),t.rotationDeg)
      local.multiply(new Matrix4().makeScale(t.scaleX,t.scaleY,1)).multiply(new Matrix4().makeTranslation(-t.anchorX,-t.anchorY,0))
      matrix = matrix.clone().multiply(local); this.models.set(current.id,matrix)
    }
    return this.models.get(layer.id)!
  }
  /** Camera-space affine for a local XY card, without homogeneous division. */
  cameraModel(layer: Layer): Matrix4 { return this.view.clone().multiply(this.model(layer)) }
  /** Project a source-plane point. Near/behind points return null, never mirror. */
  project(layer: Layer, point: { x: number; y: number }): SpatialPoint | null {
    return this.project3D(layer,{...point,z:0})
  }
  /** Project explicit local XYZ. Legacy project() remains strictly an XY card. */
  project3D(layer:Layer,point:SpatialPoint):SpatialPoint|null{
    return this.projectCameraPoint(new Vector3(point.x,point.y,point.z).applyMatrix4(this.cameraModel(layer)))
  }
  /** Project a camera-space point; bulk callers may borrow one cameraModel
   * matrix for a complete vertex stream. Non-finite coordinates reject. */
  projectCameraPoint(p:SpatialPoint):SpatialPoint|null{
    if(![p.x,p.y,p.z].every(Number.isFinite))throw new Error('Invalid spatial camera point.')
    return p.z>=this.near?{x:this.scene.composition.width/2+this.focal*p.x/p.z,y:this.scene.composition.height/2+this.focal*p.y/p.z,z:p.z}:null
  }
  /** Unit ray in camera coordinates, for explicit XYZ triangle queries. */
  cameraRay(point:{x:number;y:number}):Ray{
    return new Ray(new Vector3(),new Vector3((point.x-this.scene.composition.width/2)/this.focal,(point.y-this.scene.composition.height/2)/this.focal,1).normalize())
  }
  /** Exact inverse homography/ray-plane intersection. Edge-on or behind planes
   * return null. Returned coordinates are original layer-local XY, not display TRS. */
  unproject(layer: Layer, point: { x: number; y: number }): { x:number;y:number } | null {
    return this.unprojectMatrix(this.cameraModel(layer),point)
  }
  /** Inverse of the camera-space XY-plane homography. Singular/behind planes are rejected. */
  private unprojectMatrix(matrix: Matrix4, point:{x:number;y:number}):{x:number;y:number}|null {
    const m=matrix.elements, f=this.focal, x=this.scene.composition.width/2,y=this.scene.composition.height/2
    const h=new Matrix3().set(f*m[0]+x*m[2],f*m[4]+x*m[6],f*m[12]+x*m[14], f*m[1]+y*m[2],f*m[5]+y*m[6],f*m[13]+y*m[14],m[2],m[6],m[14])
    const a=new Vector3(m[0],m[1],m[2]),b=new Vector3(m[4],m[5],m[6]),origin=new Vector3(m[12],m[13],m[14])
    // Relative signed volume detects a plane through the camera even when large
    // homogeneous translations would obscure determinant cancellation.
    if(Math.abs(a.clone().cross(b).dot(origin))<=1e-10*a.length()*b.length()*Math.max(1,origin.length()))return null
    const p=new Vector3(point.x,point.y,1).applyMatrix3(h.invert())
    if(Math.abs(p.z)<1e-12)return null
    const result={x:p.x/p.z,y:p.y/p.z}
    const cameraPoint=new Vector3(result.x,result.y,0).applyMatrix4(matrix)
    return cameraPoint.z>=this.near ? result : null
  }
  /** Translate on the parent XY plane at the layer's fixed local Z. Screen
   * delta is composition px. Own tilt does not change this movement plane.
   * Returns parent-local XY placement, or null when the ray is parallel/behind. */
  moveByScreen(layer:Layer, delta:{x:number;y:number}):{x:number;y:number}|null {
    const t=this.pose(layer), parent=layer.parentId?this.index.get(layer.parentId):undefined
    const plane=this.view.clone().multiply(parent?this.model(parent):new Matrix4()).multiply(new Matrix4().makeTranslation(0,0,sampleSpatialScalar(layer,this.overrides,'depth25d.z',layer.depth25d?.z??0)))
    const pivot=new Vector3(t.x+t.anchorX,t.y+t.anchorY,0).applyMatrix4(plane)
    if(pivot.z<this.near)return null
    const hit=this.unprojectMatrix(plane,{x:this.scene.composition.width/2+this.focal*pivot.x/pivot.z+delta.x,y:this.scene.composition.height/2+this.focal*pivot.y/pivot.z+delta.y})
    return hit?{x:hit.x-t.anchorX,y:hit.y-t.anchorY}:null
  }
  /** Conservative bounds of a convex local rectangle, clipped at the near
   * plane before division. A corner behind near does not hide the whole card. */
  bounds(layer: Layer, corners: readonly {x:number;y:number}[]): PathBounds | null {
    return this.bounds3D(layer,corners.map(p=>({...p,z:0})))
  }
  /** Bounds of one convex explicit XYZ polygon, clipped before division. */
  bounds3D(layer:Layer,points:readonly SpatialPoint[]):PathBounds|null{return this.boundsPolygons(layer,[points])}
  /** Stream convex polygons through one camera matrix. Shared by flat cards and
   * fixed-topology deformed surfaces; no dense per-frame buffer is retained. */
  boundsPolygons(layer:Layer,polygons:Iterable<readonly SpatialPoint[]>):PathBounds|null{
    const matrix=this.cameraModel(layer)
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
    const iterator=polygons[Symbol.iterator]();let next=iterator.next()
    while(!next.done){
      const polygon=next.value
      const points=polygon.map(p=>new Vector3(p.x,p.y,p.z).applyMatrix4(matrix)),clipped:Vector3[]=[]
      if(points.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))throw new Error('Invalid spatial polygon coordinates.')
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],ai=a.z>=this.near,bi=b.z>=this.near
        if(ai)clipped.push(a)
        if(ai!==bi)clipped.push(a.clone().lerp(b,(this.near-a.z)/(b.z-a.z)))
      }
      for(const p of clipped){const q=this.projectCameraPoint(p)!;minX=Math.min(minX,q.x);minY=Math.min(minY,q.y);maxX=Math.max(maxX,q.x);maxY=Math.max(maxY,q.y)}
      next=iterator.next()
    }
    return minX===Infinity?null:{x:minX,y:minY,width:maxX-minX,height:maxY-minY}
  }
  /** Compose right-handed Euler rotations, degrees, in the documented order. */
  private rotate(matrix:Matrix4,x=0,y=0,z=0):void {
    const r=Math.PI/180
    matrix.multiply(new Matrix4().makeRotationZ(z*r)).multiply(new Matrix4().makeRotationY(y*r)).multiply(new Matrix4().makeRotationX(x*r))
  }
}
