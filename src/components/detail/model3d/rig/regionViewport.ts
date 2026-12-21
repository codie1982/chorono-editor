import { DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshStandardMaterial, MOUSE,
  OrthographicCamera, Scene, Vector2, WebGLRenderer, type Object3D } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { modelFraming } from '@/lib/model3d/render/modelFraming'
import { facePatch } from '@/lib/model3d/face/regions/patch'
import { pickRegion, type FaceRegion, type RegionId } from '@/lib/model3d/face/regions/surface'

/** Render on demand to a private canvas. Borrow the model placement until
 * dispose. All brush geometry, event listeners and WebGL state are local. */
export function regionViewport(canvas:HTMLCanvasElement,root:Object3D) {
  const {radius,center} = modelFraming(root)
  const scene = new Scene(), features = new Group()
  const light = new DirectionalLight(0xfff9ed,2.1)
  light.position.set(-3,5,5)
  scene.add(root,features,light,new HemisphereLight(0xf4f8ff,0xffe1cc,1.8))
  const camera = new OrthographicCamera(-radius,radius,radius,-radius,radius*.001,radius*20)
  const renderer = new WebGLRenderer({canvas,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(2,canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1))
  const controls = new OrbitControls(camera,canvas)
  controls.zoomToCursor = true
  controls.minZoom = .3
  controls.maxZoom = 180
  const draw = ()=>renderer.render(scene,camera)
  const resize = ()=>{
    const w = Math.max(1,canvas.clientWidth), h = Math.max(1,canvas.clientHeight)
    const scale = radius*1.07/Math.min(w,h)
    camera.left = -w*scale; camera.right = w*scale
    camera.bottom = -h*scale; camera.top = h*scale
    camera.updateProjectionMatrix()
    renderer.setSize(w,h,false)
    draw()
  }
  const fit = ()=>{
    camera.position.copy(center)
    camera.position.z+=radius*4
    controls.target.copy(center)
    camera.zoom = 1
    controls.update()
    resize()
  }
  const observer = new ResizeObserver(resize)
  controls.addEventListener('change',draw)
  const clear = ()=>{
    for (const child of features.children) if (child instanceof Mesh) {
      child.geometry.dispose()
      child.material.dispose()
    }
    features.clear()
  }
  const dispose = ()=>{
    observer.disconnect()
    controls.removeEventListener('change',draw)
    controls.dispose()
    clear()
    scene.clear()
    renderer.dispose()
  }
  try {fit(); observer.observe(canvas)} catch (error) {dispose(); throw error}
  return {
    dispose,fit,
    /** Convert CSS-pixel bounds to world-space half axes at current zoom. */
    pick(id:RegionId,a:Vector2,b:Vector2) {
      const w = canvas.clientWidth, h = canvas.clientHeight
      const center = new Vector2((a.x+b.x)/w-1,1-(a.y+b.y)/h)
      const unit = (camera.top-camera.bottom)/(camera.zoom*h)
      const rx = Math.abs(a.x-b.x)*.5, ry = Math.abs(a.y-b.y)*.5
      const size = id==='mouth' ? 1.4 : 1
      const aspect = id.startsWith('brow') ? .23 : id==='mouth' ? .34 : .74
      const width = rx>3 ? rx : Math.min(w,h)*.052*size
      return pickRegion(root,camera,center,width*unit,(ry>3?ry:width*aspect)*unit,id)
    },
    /** The left button belongs to a brush or Orbit. Right drag always pans. */
    show(regions:readonly FaceRegion[],active:RegionId|null,test:number,hidden:boolean) {
      controls.mouseButtons.LEFT = active ? null : MOUSE.ROTATE
      clear()
      if (!hidden) for (const region of regions) {
        const eye = region.id.startsWith('eye')
        const mesh = new Mesh(facePatch(region),new MeshStandardMaterial({
          vertexColors:true,side:DoubleSide,roughness:eye ? .29 : .73,
        }))
        mesh.matrixAutoUpdate = false
        mesh.matrix.copy(region.bindToWorld)
        const weights = mesh.morphTargetInfluences!
        if (region.id===active) weights[region.id==='mouth'?2:0] = test/100
        features.add(mesh)
      }
      draw()
    },
  }
}
