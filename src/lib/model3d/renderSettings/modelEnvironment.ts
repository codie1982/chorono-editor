/** Render lighting and HDR settings. Colors are normalized RGB, rotation is
 * degrees, and the optional HDR reference identifies a project-owned file. */
export interface ModelEnvironment {
  hdrHash: string | null
  hdrName?: string
  rotationDegrees: number
  strength: number
  visible: boolean
  skyColor: [number, number, number]
  skyStrength: number
}

/** Start from the same sky and environment defaults as Chorono Render. */
export function defaultModelEnvironment(): ModelEnvironment {
  return { hdrHash: null, rotationDegrees: 0, strength: 1, visible: false, skyColor: [139 / 255, 188 / 255, 232 / 255], skyStrength: 1 }
}

/** Validate persisted numeric controls before the editor binds the panel. The
 * render host verifies the referenced HDR separately when accepting the job. */
export function assertModelEnvironment(value: ModelEnvironment): void {
  const inRange = (number: unknown, max: number) => typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= max
  if (!value || !inRange(value.rotationDegrees, 360) || !inRange(value.strength, 10) || !inRange(value.skyStrength, 10) ||
      typeof value.visible !== 'boolean' || !Array.isArray(value.skyColor) || value.skyColor.length !== 3 ||
      !value.skyColor.every(channel => inRange(channel, 1)) ||
      value.hdrHash !== null && (typeof value.hdrHash !== 'string' || !/^[0-9a-f]{64}$/.test(value.hdrHash)) ||
      value.hdrName !== undefined && (typeof value.hdrName !== 'string' || value.hdrName.length > 200))
    throw new Error('Invalid 3D render environment.')
}
