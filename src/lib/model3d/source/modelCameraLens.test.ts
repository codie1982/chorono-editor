import { describe, expect, it } from 'vitest'
import { changeModelCameraSensor, focalLengthFromVerticalFov, modelCameraSensorWidth, verticalFovFromFocalLength } from './modelCameraLens'
import { assertSceneObjects, cameraFromView, viewFromCamera } from './modelSceneObjects'

const camera = cameraFromView('shot', {
  yaw: 0, pitch: 0, targetX: 0, targetY: 0, targetZ: 0, distance: 5,
  projection: 'perspective', orthoHeight: 4, fov: 90,
})

describe('authored 3D camera lens', () => {
  it('uses effective sensor height and the vertical FOV throughout landscape and portrait outputs', () => {
    expect(modelCameraSensorWidth(camera.sensor)).toBe(36)
    expect(focalLengthFromVerticalFov(90, 36, 1)).toBeCloseTo(18)
    expect(focalLengthFromVerticalFov(90, 36, 1.5)).toBeCloseTo(12)
    expect(focalLengthFromVerticalFov(90, 36, .75)).toBeCloseTo(24)
    expect(verticalFovFromFocalLength(12, 36, 1.5)).toBeCloseTo(90)
    expect(verticalFovFromFocalLength(.01, 36, 1)).toBe(150)
    expect(verticalFovFromFocalLength(9000, 36, 1)).toBe(5)
  })

  it('keeps an editing-only format alias neutral and preserves focal length when sensor size changes', () => {
    expect(changeModelCameraSensor(camera, { widthMm: 36 }, 1.5).fov).toBe(90)
    const aps = changeModelCameraSensor(camera, 'aps-c-canon', 1.5)
    expect(aps.fov).toBeCloseTo(63.55183, 4)
    expect(focalLengthFromVerticalFov(aps.fov, 22.3, 1.5)).toBeCloseTo(12)
    expect(camera.sensor).toBeUndefined()
  })

  it('validates a portable camera lens and clipped view without requiring new fields on old cameras', () => {
    const scene = (extra = {}) => ({ objects: [{ ...camera, ...extra }], activeCameraId: camera.id })
    expect(() => assertSceneObjects(scene())).not.toThrow()
    const authored = { ...camera, sensor: { widthMm: 61 }, clipping: { near: .1, far: 300 } }
    const portable = JSON.parse(JSON.stringify(scene(authored)))
    expect(() => assertSceneObjects(portable)).not.toThrow()
    expect(portable.objects[0]).toEqual(authored)
    const view = viewFromCamera(authored)
    expect(cameraFromView('replacement', view).clipping).toEqual(authored.clipping)
    expect(() => assertSceneObjects(scene({ sensor: 'unknown' }))).toThrow(/sensor/)
    expect(() => assertSceneObjects(scene({ sensor: { widthMm: .5 } }))).toThrow(/sensor/)
    expect(() => assertSceneObjects(scene({ clipping: { near: -1, far: 40 } }))).toThrow(/clipping/)
    expect(() => assertSceneObjects(scene({ clipping: { near: 10, far: 10 } }))).toThrow(/clipping/)
  })
})
