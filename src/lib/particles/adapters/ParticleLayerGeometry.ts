import { fontAssetService } from '@/lib/asset/fonts'
import { translateSplineData } from '@/lib/spline/geometry/translateSplineData'
import { measureTextLayout } from '@/lib/text/measureText'
import type { Layer, ChronoScene } from '@/lib/types'
import type { SplinePathData } from '@/lib/types/spline'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import type { FlattenedContour } from '@/lib/geometry/flattenPathContours'
import { flattenPathContours } from '@/lib/geometry/flattenPathContours'
import { classifyPlanarBoundaries } from '@/lib/geometry/planar/boundaries'
import { ShapeToSplineConverter, pathDefinitionToSpline } from '@/lib/geometry/conversion/ShapeToSplineConverter'
import { SplineToMeshConverter } from '@/lib/geometry/conversion/SplineToMeshConverter'
import { splineToPathDefinition } from '@/lib/spline'
import { bezierPathToNormalized } from '@/lib/registry/definitions/path/BezierPathDefinition'
import { Mesh2DBoundaryRingExtractor } from '@/lib/geometry/mesh2d'
import { Mesh2DSurfaceSampler, resolveMeshSurfaceCoordinate } from '@/lib/geometry/mesh2d/Mesh2DSurfaceSampler'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { measureJson } from '@/lib/format/json'
import { textToSplineData } from '@/lib/text/GlyphOutlineExtractor'
import { fontCatalog } from '@/lib/asset/fonts/FontCatalog'
import { splineTopologySignature } from '@/lib/modifiers/spline/identity'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'

export interface ParticleLocalGeometry {
  readonly contours: readonly FlattenedContour[]
  readonly solidContours: readonly FlattenedContour[]
  readonly mesh?: Mesh2DGeometry
  readonly meshRingIndices?: readonly (readonly number[])[]
  readonly outlineIdentity?: string
}

/**
 * Bounded 2D source/collider conversion owner. Reuses shape/spline/path,
 * robust material-boundary classification and Mesh2D topology/triangulation.
 * Curves flatten to 0.25 local px with 2048 vertices/64 contours; no guessed
 * hull or bounding rectangle is accepted. Cached geometry and copied text
 * outlines have explicit shared-budget ownership, released on dispose.
 */
export class ParticleLayerGeometry {
  private readonly outlines = new Map<string, SplinePathData>()
  private readonly cache = new Map<string, { layer: Layer; key: string; geometry: ParticleLocalGeometry; bytes: number; sampler?: Mesh2DSurfaceSampler }>()
  private readonly reservation: ResourceReservation
  private bytes = 256
  private disposed = false

  constructor(private readonly budget: ResourceAllocator) {
    const reservation = budget.reserve('derived', this.bytes)
    if (!reservation) throw new Error('Particle geometry memory admission refused')
    this.reservation = reservation; reservation.commit()
  }

  /**
   * Prepare static text outlines using the existing bounded font owner. The
   * profile uses real glyph outlines, one explicit
   * imported font or default Geist, and native ink placement. A single normal glyph is supported; complex/styled text requires explicit spline conversion.
   * Async cancellation releases scratch and leaves no partially cached outline.
   */
  async prepareText(scene: ChronoScene, layers: readonly Layer[], signal?: AbortSignal): Promise<void> {
    for (const layer of layers) if (layer.type === 'text' && !this.outlines.has(layer.id)) {
      if (signal?.aborted) throw new Error('Particle text preparation cancelled')
      const text = layer.text
      if (!text || /[\r\n]/.test(text.value) || text.letterSpacing || text.direction && text.direction !== 'horizontal') throw new Error(`Particle text ${layer.id}: convert complex layout to an explicit spline first`)
      if (scene.timelines.some(t => t.tracks.some(track => track.target.startsWith(`layers.${layer.id}.text.`) && track.keyframes.length))) throw new Error(`Particle text ${layer.id}: animated glyph source requires explicit outline conversion`)
      const display = text.uppercase ? text.value.toUpperCase() : text.value
      if (Array.from(display).length !== 1 || text.fontWeight && !['normal', '400'].includes(text.fontWeight) || text.fontStyle && text.fontStyle !== 'normal') throw new Error(`Particle text ${layer.id}: convert styled or multi-character text to spline for accurate glyph collision`)
      const fonts = fontCatalog(scene.assets).find(text.fontFamily ?? '')
      const url = fonts[0]?.asset.url
      const fontAsset = fonts[0]?.asset ?? { id: 'particle-default-geist', name: 'GeistVF.woff', type: 'font' as const, url: '/fonts/GeistVF.woff', metadata: { notes: 'family: ParticleDefaultGeist' } }
      if (!url && text.fontFamily && !/geist/i.test(text.fontFamily)) throw new Error(`Particle text ${layer.id}: import a TTF/OTF/WOFF font or convert to spline`)
      const scratch = this.budget.reserve('scratch', 32 * 1024 ** 2)
      if (!scratch) throw new Error('Particle text scratch admission refused')
      let font: Awaited<ReturnType<typeof fontAssetService.acquire>> | undefined
      try {
        font = await fontAssetService.acquire(fontAsset, { signal })
        let outline = await textToSplineData(display, text.fontSize, url, { signal })
        if (signal?.aborted || this.disposed) throw new Error('Particle text preparation cancelled')
        if (!outline) throw new Error(`Particle text ${layer.id} has no drawable outline`)
        if (typeof document === 'undefined') throw new Error('Particle glyph placement requires the browser font-metric adapter')
        const context = document.createElement('canvas').getContext('2d')
        if (!context) throw new Error('Particle glyph placement metrics are unavailable')
        context.font = `normal normal ${text.fontSize}px ${JSON.stringify(font.value.alias)}`; context.textBaseline = 'top'
        const metrics = context.measureText(display), width = measureTextLayout({ ...text, fontFamily: font.value.alias }).width
        const left = text.textAlign === 'center' ? -width / 2 : text.textAlign === 'right' ? -width : 0
        outline = translateSplineData(outline, left + (metrics.actualBoundingBoxRight - metrics.actualBoundingBoxLeft) / 2,
          (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2)
        const measured = measureJson(outline), bytes = measured.chars * 2 + measured.nodes * 32
        if (!this.reservation.resize(this.bytes + bytes)) throw new Error('Particle text output admission refused')
        this.outlines.set(layer.id, outline); this.bytes += bytes
      } finally { font?.release(); scratch.release() }
    }
  }

  /** Resolve current local geometry; caller owns evaluated layer selection and world transforms. */
  get(layer: Layer, fill = false): ParticleLocalGeometry {
    if (this.disposed) throw new Error('Particle geometry is disposed')
    const cached = this.cache.get(layer.id)
    if (cached?.layer === layer && (!fill || cached.geometry.mesh)) return cached.geometry
    const scratch = this.budget.reserve('scratch', 8 * 1024 ** 2)
    if (!scratch) throw new Error('Particle geometry scratch admission refused')
    try {
      const source = { type: layer.type, shape: layer.shape, shapeKind: layer.shapeKind, size: layer.size, shapeParams: layer.shapeParams,
        cornerRadius: layer.style?.cornerRadius, spline: layer.spline, path: layer.path, mesh: layer.mesh2d?.geometry, text: layer.text }
      measureJson(source, { maxBytes: 1024 ** 2, maxChars: 1024 ** 2, maxNodes: 50000 })
      const key = canonicalJson(source)
      if (cached?.key === key && (!fill || cached.geometry.mesh)) {
        cached.layer = layer
        return cached.geometry
      }
      let geometry: ParticleLocalGeometry
      if (layer.type === 'mesh2d' && layer.mesh2d) {
        const mesh = layer.mesh2d.geometry
        if (mesh.topology.vertexIds.length > 2048 || mesh.topology.triangleIndices.length > 12288) throw new Error('Particle Mesh2D source exceeds reference geometry budget')
        const rings = new Mesh2DBoundaryRingExtractor().extract(mesh)
        const contours = rings.map(ring => ({ closed: true, points: ring.points.map(p => ({ ...p })) }))
        geometry = { contours, solidContours: contours, mesh, meshRingIndices: rings.map(ring => ring.vertexIndices) }
      } else {
        const spline = this.spline(layer), path = splineToPathDefinition(spline)
        if (path.commands.length > 4096) throw new Error('Particle outline command budget exceeded')
        const contours = flattenPathContours(path, 0.25, 2048, 64, { label: 'Particle' })
        const classified = classifyPlanarBoundaries(contours, spline.fillRule)
        const solidContours = contours.filter((contour, i) => contour.closed && classified.roles[i] !== 0)
        let mesh: Mesh2DGeometry | undefined
        if (fill) {
          if (contours.some(contour => !contour.closed)) throw new Error('Particle fill source requires closed material contours')
          const flat = { closed: true, commands: solidContours.flatMap(ring => [
            ...ring.points.map((p, i) => ({ type: i === 0 ? 'M' as const : 'L' as const, x: p.x, y: p.y })), { type: 'Z' as const },
          ]) }
          mesh = new SplineToMeshConverter().convert(layer.id, pathDefinitionToSpline(flat, 'evenodd'), 0.25).geometry
        }
        const outlineIdentity = layer.spline ? splineTopologySignature(layer.spline) : layer.shapeKind ?? layer.shape ?? layer.type
        geometry = { contours, solidContours, mesh, outlineIdentity }
      }
      const measured = measureJson(geometry), bytes = measured.chars * 2 + measured.nodes * 48 + key.length * 2 + (geometry.mesh?.topology.triangleIndices.length ?? 0) / 3 * 8
      if (!this.reservation.resize(this.bytes + bytes)) throw new Error('Particle geometry cache admission refused')
      const sampler = geometry.mesh ? new Mesh2DSurfaceSampler(geometry.mesh) : undefined
      this.cache.set(layer.id, { layer, key, geometry, bytes, sampler })
      this.bytes += bytes - (cached?.bytes ?? 0); this.reservation.resize(this.bytes)
      return geometry
    } catch (error) { this.reservation.resize(this.bytes); throw error } finally { scratch.release() }
  }

  /** Uniform actual triangle-area emission in layer-local pixels. */
  sampleFill(layer: Layer, u: number, v: number): { x: number; y: number } {
    this.get(layer, true)
    const sampler = this.cache.get(layer.id)?.sampler
    if (!sampler) throw new Error('Particle source has no triangle surface')
    return sampler.sample(u, v)
  }

  /** Bind the chosen filled material point to its source triangle. */
  bindFill(layer: Layer, u: number, v: number): (layer: Layer) => { x: number; y: number } {
    const birth = this.get(layer, true)
    const sampler = this.cache.get(layer.id)?.sampler
    if (!sampler) throw new Error('Particle source has no triangle surface')
    const coordinate = sampler.coordinate(u, v)
    const outlineIdentity = birth.outlineIdentity
    return next => {
      const { mesh, outlineIdentity: current } = this.get(next, true)
      if (!mesh) throw new Error('Particle emission surface is missing')
      if (current !== outlineIdentity) throw new Error('Particle emission surface topology changed')
      return resolveMeshSurfaceCoordinate(mesh, coordinate)
    }
  }

  /** Drop all copied geometry before releasing its shared-budget reservation. */
  dispose(): void { this.disposed = true; this.cache.clear(); this.outlines.clear(); this.reservation.release() }

  /** Named representation adapters preserve real contours; unknown source types fail explicitly. */
  private spline(layer: Layer): SplinePathData {
    if (layer.type === 'shape' && layer.size) return new ShapeToSplineConverter().convert({ kind: layer.shapeKind ?? layer.shape ?? 'rect', size: layer.size, params: layer.shapeParams, cornerRadius: layer.style?.cornerRadius })
    if (layer.type === 'image' && layer.size) return new ShapeToSplineConverter().convert({ kind: 'rect', size: layer.size })
    if (layer.type === 'spline' && layer.spline) return layer.spline
    if (layer.type === 'path' && layer.path) return pathDefinitionToSpline(bezierPathToNormalized(layer), 'nonzero')
    if (layer.type === 'text') {
      const outline = this.outlines.get(layer.id)
      if (!outline) throw new Error(`Particle text ${layer.id}: outline is not prepared`)
      return outline
    }
    throw new Error(`Particle geometry ${layer.id}: unsupported ${layer.type}; choose an explicit outline/primitive profile`)
  }
}
