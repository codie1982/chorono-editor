import { describe, expect, it } from 'vitest'
import {
  BoxGeometry, LineLoop, BufferGeometry, LineBasicMaterial, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial,
  OrthographicCamera, PerspectiveCamera, Scene,
} from 'three'
import { clusteredCameraSupport, clusteredSceneSupport } from './clusteredSupport'

describe('clustered renderer profile', () => {
  it('accepts rigid opaque PBR geometry, including an off-camera caster', () => {
    const scene = new Scene()
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
    mesh.position.x = -100
    mesh.castShadow = true
    const light = new DirectionalLight()
    light.castShadow = true
    scene.add(mesh, light)
    expect(clusteredSceneSupport(scene)).toBeNull()
    expect(clusteredCameraSupport(new PerspectiveCamera())).toBeNull()
    expect(clusteredCameraSupport(new OrthographicCamera())).toMatch(/perspective camera/)
  })

  it('keeps authored native curves on Classic while allowing inspection helpers', () => {
    const scene = new Scene(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
    const line = new LineLoop(new BufferGeometry(), new LineBasicMaterial())
    scene.add(mesh, line)
    expect(clusteredSceneSupport(scene)).toBeNull()
    line.userData.choronoShapeId = 'ellipse'
    expect(clusteredSceneSupport(scene)).toMatch(/Native Shape curves use Classic/)
    mesh.geometry.dispose(); mesh.material.dispose(); line.geometry.dispose(); line.material.dispose()
  })

  it('reports unsupported directions, deformation, and material profiles before drawing', () => {
    const scene = new Scene()
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
    scene.add(mesh)
    mesh.scale.x = -1
    expect(clusteredSceneSupport(scene)).toMatch(/positive transform/)
    mesh.scale.x = 1
    mesh.morphTargetInfluences = [0]
    expect(clusteredSceneSupport(scene)).toMatch(/rigid geometry/)
    mesh.morphTargetInfluences = undefined
    mesh.material.side = DoubleSide
    expect(clusteredSceneSupport(scene)).toMatch(/front-sided PBR/)
  })
})
