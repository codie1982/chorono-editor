import { describe, expect, it } from 'vitest'
import {
  BoxGeometry, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial,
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
