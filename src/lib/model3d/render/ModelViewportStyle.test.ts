import { AmbientLight, BoxGeometry, Group, InstancedMesh, LineSegments, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three'
import { expect, it } from 'vitest'
import { newPrimitive } from '../modeling/poly/primitiveSource'
import { evaluatePolyObject } from '../modeling/poly/evaluatePolyObject'
import { ModelViewportStyle } from './ModelViewportStyle'

it('renders each logical box edge once and rolls back borrowed materials and lights even on an aborted viewport draw', () => {
  const scene = new Scene(), root = new Group(), camera = new PerspectiveCamera(), style = new ModelViewportStyle()
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial({ color: '#c04031' })
  const mesh = new Mesh(geometry, material), light = new AmbientLight(0xffffff), hidden = new AmbientLight(0xffffff)
  const topology = evaluatePolyObject(newPrimitive('box', 'fixture')).mesh
  hidden.visible = false
  scene.add(root, light, hidden); root.add(mesh)
  try {
    expect(() => style.draw(scene, camera, [root], 'wireframe', () => topology, () => {
      expect(mesh.material.visible).toBe(false)
      expect(light.visible).toBe(false)
      expect(mesh.children).toHaveLength(1)
      const edge = mesh.children[0] as LineSegments
      expect(edge).toBeInstanceOf(LineSegments)
      expect(edge.geometry.getAttribute('position').count).toBe(24)
      throw new Error('draw aborted')
    })).toThrow('draw aborted')
    expect(mesh.children).toEqual([])
    expect(mesh.material).toBe(material)
    expect(light.visible).toBe(true)
    expect(hidden.visible).toBe(false)
    expect(scene.children).toEqual([root, light, hidden])

    style.draw(scene, camera, [root], 'edged-faces', () => topology, () => {
      expect(mesh.material).not.toBe(material)
      expect(mesh.material.visible).toBe(true)
      expect(mesh.children[0]).toBeInstanceOf(LineSegments)
    })
    style.draw(scene, camera, [root], 'shaded', () => topology, () => {
      expect(mesh.material).not.toBe(material)
      expect(mesh.children).toHaveLength(0)
    })
    expect(mesh.material).toBe(material)
  } finally { style.dispose(); material.dispose(); geometry.dispose() }
})

it('keeps the instanced transform buffer borrowed for the Edged Faces pass', () => {
  const scene = new Scene(), style = new ModelViewportStyle(), camera = new PerspectiveCamera()
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  const instances = new InstancedMesh(geometry, material, 2)
  scene.add(instances)
  try {
    style.draw(scene, camera, [instances], 'edged-faces', () => undefined, () => {
      const [outline] = instances.children as InstancedMesh[]
      expect(outline).toBeInstanceOf(InstancedMesh)
      expect(outline.instanceMatrix).toBe(instances.instanceMatrix)
      expect(outline.count).toBe(2)
    })
    expect(instances.children).toHaveLength(0)
    expect(instances.material).toBe(material)
  } finally { style.dispose(); instances.dispose(); material.dispose(); geometry.dispose() }
})
