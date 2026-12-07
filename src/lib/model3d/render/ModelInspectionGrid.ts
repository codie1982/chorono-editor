import { BufferGeometry, DoubleSide, Float32BufferAttribute, Line, LineBasicMaterial, Mesh, PlaneGeometry, ShaderMaterial, Vector2, type Group } from 'three'
import type { ModelViewCamera } from '../inspection/types'
import { DEFAULT_MODEL_MEASUREMENT, type ModelMeasurementSettings } from '../measurement/modelMeasurement'
import { visibleGridSpan, visibleGridStep, type ModelGridMode } from '../measurement/gridSpacing'

/** XZ editor grid. One composition owns the analytical grid plane and axis,
 * both reused during navigation. Infinite mode fades around the camera target;
 * finite mode displays a square around the origin in world space. */
export class ModelInspectionGrid {
  private readonly material = new ShaderMaterial({
    uniforms: { majorStep: { value: 1 }, minorDivisions: { value: 5 }, planeHalf: { value: 10000 }, fadeRadius: { value: 6000 },
      worldCenter: { value: new Vector2() }, gridOffset: { value: new Vector2() } },
    vertexShader: `varying vec2 relativeXZ;
      uniform float planeHalf;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        relativeXZ = vec2(position.x, -position.y) * planeHalf;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `varying vec2 relativeXZ;
      uniform float majorStep;
      uniform float minorDivisions;
      uniform float fadeRadius;
      uniform vec2 worldCenter;
      uniform vec2 gridOffset;
      float lineAt(vec2 p) {
        vec2 derivative = max(fwidth(p), vec2(0.00001));
        vec2 distanceToLine = abs(fract(p - 0.5) - 0.5) / derivative;
        float aliasFade = 1.0 - smoothstep(0.35, 1.0, max(derivative.x, derivative.y));
        return (1.0 - clamp(min(distanceToLine.x, distanceToLine.y), 0.0, 1.0)) * aliasFade;
      }
      void main() {
        // Keep line phase near zero even when the camera target is far from the
        // origin; world-space floats lose sub-unit detail around large targets.
        vec2 gridPoint = relativeXZ + gridOffset;
        vec2 axisPoint = relativeXZ + worldCenter;
        float minor = lineAt(gridPoint / (majorStep / minorDivisions));
        float major = lineAt(gridPoint / majorStep);
        float xAxis = 1.0 - clamp(abs(axisPoint.y) / max(fwidth(axisPoint.y) * 1.5, 0.00001), 0.0, 1.0);
        float zAxis = 1.0 - clamp(abs(axisPoint.x) / max(fwidth(axisPoint.x) * 1.5, 0.00001), 0.0, 1.0);
        vec3 color = vec3(0.29, 0.36, 0.47);
        color = mix(color, vec3(0.45, 0.53, 0.64), major);
        color = mix(color, vec3(0.97, 0.37, 0.40), xAxis);
        color = mix(color, vec3(0.34, 0.59, 0.98), zAxis);
        float opacity = max(max(minor * 0.12, major * 0.32), max(xAxis, zAxis) * 0.88);
        float fade = fadeRadius > 0.0 ? 1.0 - smoothstep(fadeRadius * 0.25, fadeRadius, length(relativeXZ)) : 1.0;
        gl_FragColor = vec4(color, opacity * fade);
      }`,
    transparent: true, depthWrite: false, depthTest: true, side: DoubleSide,
  })
  private readonly grid = new Mesh(new PlaneGeometry(2, 2), this.material)
  private readonly yGeometry = new BufferGeometry()
  private readonly yMaterial = new LineBasicMaterial({ color: 0x4ade80, depthTest: true, depthWrite: false })
  private readonly yAxis = new Line(this.yGeometry, this.yMaterial)

  constructor(parent: Group | import('three').Scene) {
    this.grid.name = '3D inspection grid'
    this.grid.userData.choronoInspectionGrid = true
    this.grid.rotation.x = -Math.PI / 2
    this.grid.frustumCulled = false
    this.yGeometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3))
    this.yAxis.name = 'Y axis indicator'
    parent.add(this.grid, this.yAxis)
    this.setVisible(false)
  }

  /** Update reused helper uniforms in metres. Finite mode spans 20 original
   * major intervals. Visual spacing can coarsen on zoom and has no effect on snap. */
  configure(view: ModelViewCamera, width: number, height: number, mode: ModelGridMode, settings: ModelMeasurementSettings = DEFAULT_MODEL_MEASUREMENT): void {
    this.setVisible(mode !== 'hidden')
    if (mode === 'hidden') return
    const finite = mode === 'finite'
    const major = visibleGridStep(view, width, height, settings.gridBaseMeters)
    const planeSide = finite ? settings.gridBaseMeters * 20 : Math.max(20000, visibleGridSpan(view, width, height) * 8, view.distance * 20)
    const centerX = finite ? 0 : view.targetX, centerZ = finite ? 0 : view.targetZ
    this.grid.scale.set(planeSide / 2, planeSide / 2, 1)
    this.grid.position.set(centerX, 0, centerZ)
    this.material.uniforms.majorStep.value = major
    this.material.uniforms.minorDivisions.value = settings.subdivisions
    this.material.uniforms.planeHalf.value = planeSide / 2
    this.material.uniforms.fadeRadius.value = finite ? 0 : view.projection === 'perspective' ? view.distance * 8 : planeSide * 0.3
    this.material.uniforms.worldCenter.value.set(centerX, centerZ)
    this.material.uniforms.gridOffset.value.set(centerX % major, centerZ % major)
    const position = this.yGeometry.getAttribute('position')
    position.setXYZ(1, 0, finite ? Math.min(major * 2, planeSide / 2) : major * 2, 0); position.needsUpdate = true
    this.yGeometry.computeBoundingSphere()
  }

  setVisible(visible: boolean): void { this.grid.visible = visible; this.yAxis.visible = visible }
  dispose(): void { this.grid.geometry.dispose(); this.material.dispose(); this.yGeometry.dispose(); this.yMaterial.dispose() }
}
