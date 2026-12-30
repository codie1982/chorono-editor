import { BufferGeometry, BufferAttribute, Color, DirectionalLight, HemisphereLight, MOUSE,
  OrthographicCamera, Scene, Vector2, Vector3, WebGLRenderer, Points, PointsMaterial, type Object3D } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { modelFraming } from '@/lib/model3d/render/modelFraming'
import { pickSurface } from '@/lib/model3d/face/regions/surface'
import { FaceHelperDeformer } from '@/lib/model3d/face/helpers/FaceHelperDeformer'
import { surfaceBinding } from '@/lib/model3d/face/helpers/influence'
import { neutralFaceValues } from '@/lib/model3d/face/modelFaceSource'
import type { FaceHelper, HelperId } from '@/lib/model3d/face/helpers/source'

/** Render on demand to a private canvas. Borrow the model placement until
 * dispose. All brush geometry, event listeners and WebGL state are local. */
export function regionViewport(canvas:HTMLCanvasElement,root:Object3D) {
  const {radius,center} = modelFraming(root)
  const scene = new Scene(), helper = new FaceHelperDeformer()
  let dots:Points<BufferGeometry,PointsMaterial>|undefined
  const light = new DirectionalLight(0xfff9ed,2.1)
  light.position.set(-3,5,5)
  scene.add(root,light,new HemisphereLight(0xf4f8ff,0xffe1cc,1.8))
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
    dots?.removeFromParent()
    dots?.geometry.dispose()
    dots?.material.dispose()
    dots = undefined
  }
  const dispose = ()=>{
    observer.disconnect()
    controls.removeEventListener('change',draw)
    controls.dispose()
    clear()
    helper.dispose()
    scene.clear()
    renderer.dispose()
  }
  try {fit(); observer.observe(canvas)} catch (error) {dispose(); throw error}
  return {
    dispose,fit,
    /** Convert CSS-pixel bounds to world-space half axes at current zoom. */
    pick(a:Vector2,b:Vector2) {
      const w = canvas.clientWidth, h = canvas.clientHeight
      const center = new Vector2((a.x+b.x)/w-1,1-(a.y+b.y)/h)
      const unit = (camera.top-camera.bottom)/(camera.zoom*h)
      const rx = Math.abs(a.x-b.x)*.5, ry = Math.abs(a.y-b.y)*.5
      const width = rx>3 ? rx : Math.min(w,h)*.09
      helper.reset()
      return surfaceBinding(pickSurface(root,camera,center,width*unit,(ry>3?ry:width*.7)*unit))
    },
    /** Overlay private coloured points, immediately discarded on redraw.
     * Ray picking sees only the original rest placement. */
    show(h:FaceHelper|undefined,active:boolean,test:number,weights:boolean) {
      controls.mouseButtons.LEFT = active ? null : MOUSE.ROTATE
      clear()
      const id:HelperId = 'helper_00000000000000000000000000000000'
      const result = helper.apply(root,h ? {helpers:{[id]:h},morphs:{},values:{...neutralFaceValues(),[id]:test/100}} : undefined,true)
      if (result && weights) {
        const {mesh,field} = result
        const positions = new Float32Array(field.indices.length*3), colors = new Float32Array(positions.length)
        const point = new Vector3(), color = new Color()
        field.indices.forEach((i,j)=>{
          mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).toArray(positions,j*3)
          color.setHSL(.62*(1-field.weights[j]),.95,.54).toArray(colors,j*3)
        })
        const geometry = new BufferGeometry()
        geometry.setAttribute('position',new BufferAttribute(positions,3))
        geometry.setAttribute('color',new BufferAttribute(colors,3))
        dots = new Points(geometry,new PointsMaterial({vertexColors:true,size:4,sizeAttenuation:false,depthTest:false,transparent:true}))
        dots.renderOrder = 10
        scene.add(dots)
      }
      draw()
      return result?.field.indices.length ?? 0
    },
  }
}
