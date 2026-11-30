import { hasSparseTexturePages } from '../modelSparseTexturePages'
import { MODEL_TEXTURE_INPUTS } from '../../material/materialTextureInputs'
import { FrontSide, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, type Camera, type Scene, type Texture } from 'three'

/** Report a camera limitation before starting the clustered color pass. The
 * Three meshlet pipeline handles orthographic light cameras separately. */
export function clusteredCameraSupport(camera: Camera): string | null {
  return 'isPerspectiveCamera' in camera && camera.isPerspectiveCamera === true
    ? null : 'Clustered WebGPU currently requires a perspective camera.'
}

/** Check the first clustered product profile. The renderer borrows all source
 * materials and attributes. Lines and other non-mesh scene helpers can still
 * use the standard drawing path. A scene needs at least one opaque PBR mesh. */
export function clusteredSceneSupport(scene: Scene): string | null {
  scene.updateMatrixWorld()
  let reason: string | null = null
  let meshCount = 0
  let shadowLights = 0
  scene.traverseVisible(object => {
    if (reason) return
    if (object.userData.choronoShapeId) { reason = 'Native Shape curves use Classic WebGL2.'; return }
    if ('isLight' in object && object.isLight === true && object.castShadow) {
      if (!('isDirectionalLight' in object) || object.isDirectionalLight !== true || ++shadowLights > 1) {
        reason = 'Clustered WebGPU supports one shadow-casting directional light.'
      }
    }
    if (!('isMesh' in object) || object.isMesh !== true) return
    const mesh = object as Mesh
    const { geometry } = mesh
    if (('isSkinnedMesh' in mesh && mesh.isSkinnedMesh) || ('isBatchedMesh' in mesh && mesh.isBatchedMesh)
      || mesh.morphTargetInfluences?.length || Object.keys(geometry.morphAttributes).length) {
      reason = 'Clustered WebGPU requires rigid geometry. Skinned, batched and morph meshes use Classic WebGL2.'
      return
    }
    if (mesh.matrixWorld.determinant() <= 0 || mesh.onBeforeRender !== Mesh.prototype.onBeforeRender
      || mesh.onAfterRender !== Mesh.prototype.onAfterRender || geometry.drawRange.start !== 0
      || geometry.drawRange.count !== Infinity || geometry.attributes.position?.itemSize !== 3
      || geometry.attributes.normal?.itemSize !== 3 || (geometry.index?.count ?? geometry.attributes.position.count) < 3) {
      reason = 'A mesh needs full triangle geometry, normals, a positive transform and standard draw hooks.'
      return
    }
    const material = mesh.material
    const materials = Array.isArray(material)
      ? geometry.groups.map(group => material[group.materialIndex ?? 0])
      : [material]
    if (materials.some(material => material instanceof MeshStandardMaterial && MODEL_TEXTURE_INPUTS.some(([port]) => {
      const texture = material[port]
      return texture && hasSparseTexturePages(texture)
    }))) {
      reason = 'Sparse UDIM textures use Classic WebGL2.'
      return
    }
    if (!materials.length || materials.some(material => {
      if (!material || !('isMeshStandardMaterial' in material) || material.isMeshStandardMaterial !== true) return true
      const pbr = material as MeshStandardMaterial
      if (pbr instanceof MeshPhysicalMaterial && (pbr.specularIntensity !== 1 || pbr.specularIntensityMap
        || pbr.specularColorMap || pbr.specularColor.getHex() !== 0xffffff)) return true
      return pbr.userData.choronoGraphNormal === true || pbr.transparent || pbr.alphaTest > 0 || pbr.alphaHash || pbr.alphaToCoverage || pbr.opacity < 1
        || pbr.side !== FrontSide || pbr.flatShading || pbr.wireframe || pbr.vertexColors
        || pbr.displacementMap || !pbr.depthTest || !pbr.depthWrite || !pbr.colorWrite || pbr.polygonOffset
        || pbr.clippingPlanes?.length || ('transmission' in pbr && Number(pbr.transmission) > 0)
        || Object.values(pbr).some((value: unknown) => {
          if (!value || typeof value !== 'object' || !('isTexture' in value) || value.isTexture !== true) return false
          const texture = value as Texture
          return texture.channel !== 0 || texture.userData.choronoGraphTexture && !texture.matrixAutoUpdate
        })
    })) {
      reason = 'Clustered WebGPU requires opaque, front-sided PBR materials with standard texture coordinates.'
      return
    }
    meshCount++
  })
  return reason ?? (meshCount > 0 ? null : 'Clustered WebGPU needs an opaque PBR mesh.')
}
