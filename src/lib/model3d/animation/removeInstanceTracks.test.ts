import { describe, expect, it } from 'vitest'
import { newTimeline } from '../../defaults'
import type { Timeline } from '../../types'
import { removeModelIkTracks, removeModelInstanceTracks, removeModelObjectTracks } from './removeInstanceTracks'

describe('removed 3D instance clip tracks', () => {
  it('prunes only the deleted instance path and retains similar IDs and other channels', () => {
    const paths = [
      'layers.scene.model3d.content.instances.second.nodes.n0.position.x',
      'layers.scene.model3d.content.instances.secondary.nodes.n0.position.x',
      'layers.scene.model3d.content.instances.primary.nodes.n0.position.x',
      'layers.scene.model3d.camera.yaw',
      'modifiers.scene.model3d.content.instances.second.scale',
    ]
    const clip: Timeline = { ...newTimeline(), tracks: paths.map((target, index) => ({ id: `t${index}`, target, keyframes: [] })) as Timeline['tracks'] }
    const result = removeModelInstanceTracks([clip], ['second'])
    expect(result[0].tracks.map(track => track.target)).toEqual(paths.slice(1))
    expect(clip.tracks).toHaveLength(paths.length)
    expect(result[0]).not.toBe(clip)
  })
  it('prunes a deleted primitive without touching another stable ID', () => {
    const paths = ['layers.scene.model3d.modeling.objectsById.boxA.position.z',
      'layers.scene.model3d.modeling.objectsById.boxAB.position.z', 'layers.scene.model3d.camera.yaw']
    const clip: Timeline = { ...newTimeline(), tracks: paths.map(target => ({ target, keyframes: [] })) }
    expect(removeModelObjectTracks([clip], [], ['boxA'])[0].tracks.map(track => track.target)).toEqual(paths.slice(1))
  })
  it('drops the deleted camera or lamp tracks and preserves similar IDs', () => {
    const paths = ['layers.scene.model3d.sceneObjects.objectsById.shot.position.x',
      'layers.scene.model3d.sceneObjects.objectsById.keyLight.intensity',
      'layers.scene.model3d.sceneObjects.objectsById.shotB.target.z']
    const clip = { ...newTimeline(), tracks: paths.map(target => ({ target, keyframes: [] })) }
    expect(removeModelObjectTracks([clip], [], [], ['shot', 'keyLight'])[0].tracks.map(track => track.target)).toEqual(paths.slice(2))
  })
  it('prunes removed IK mapping tracks without touching the rig or neighboring object', () => {
    const paths = ['layers.scene.model3d.content.instances.hero.rig.ik.targetOffset.x',
      'layers.scene.model3d.content.instances.hero.rig.face.values.smile',
      'layers.scene.model3d.content.instances.heroB.rig.ik.targetOffset.x']
    const clip = { ...newTimeline(), tracks: paths.map(target => ({ target, keyframes: [] })) }
    expect(removeModelIkTracks([clip], 'hero')[0].tracks.map(track => track.target)).toEqual(paths.slice(1))
  })
})
