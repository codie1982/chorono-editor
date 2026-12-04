import type { Layer } from '@/lib/types'
import type { ParticleGraphNode } from '../graph'
import { defaultParticleParameters } from './ParticleParameterSchema'
import type { ParticleSimulationSource } from './ParticleSimulationSource'

export type ParticleAnimatedField = 'rate' | 'lifetimeSeconds' | 'lifetimeMinSeconds' | 'lifetimeMaxSeconds' | 'acceleration' | 'velocity' | 'drag'
type Axis = 0 | 1

export interface ParticleParameterAddress { nodeId: string; field: ParticleAnimatedField; axis?: Axis }
export interface ParticleParameterChannel extends ParticleParameterAddress {
  path: string
  label: string
  value: number
  min: number
  max: number
  exclusiveMin?: boolean
  /** A connected socket, field helper or inactive graph retains its keys. */
  active: boolean
}

const graphPath = 'particleEmitter.simulation'
const prefix = graphPath + '.asset.parameters.'

/** Fixed-step graph keys are handled only by the particle sampler. */
export function isParticleGraphTimelineTarget(target: string): boolean {
  if (!target.startsWith('layers.')) return false
  const dot = target.indexOf('.', 7)
  if (dot === -1) return false
  const path = target.slice(dot + 1)
  return path === graphPath || path.startsWith(graphPath + '.')
}
const addressPattern = /^([\w-]{1,96})\.(rate|lifetimeSeconds|lifetimeMinSeconds|lifetimeMaxSeconds|acceleration|velocity|drag)(?:\.([01]))?$/
const axes = [0, 1] as const

/** Stable owner-relative path. Node names and graph card positions are independent of this address. */
export function particleParameterPath(nodeId: string, field: ParticleAnimatedField, axis?: Axis): string {
  return prefix + nodeId + '.' + field + (axis === undefined ? '' : '.' + axis)
}

/** Parse numeric leaves only. Whole arrays and graph identity never become channels. */
export function particleParameterAddress(path: string): ParticleParameterAddress | null {
  if (!path.startsWith(prefix)) return null
  const match = addressPattern.exec(path.slice(prefix.length))
  if (!match) return null
  const field = match[2] as ParticleAnimatedField
  if ((field === 'acceleration' || field === 'velocity') !== (match[3] !== undefined)) return null
  return { nodeId: match[1], field, ...(match[3] !== undefined ? { axis: Number(match[3]) as Axis } : {}) }
}

interface FieldProfile { label: string; min: number; exclusiveMin?: boolean; socket?: string }

const rate: FieldProfile = { label: 'Emission rate (particles/s)', min: 0, socket: 'rate' }
const lifetime: FieldProfile = { label: 'Lifetime (s)', min: 0, exclusiveMin: true }
const lifetimeMin: FieldProfile = { ...lifetime, label: 'Lifetime min (s)' }
const lifetimeMax: FieldProfile = { ...lifetime, label: 'Lifetime max (s)' }
const acceleration: FieldProfile = { label: 'Acceleration (m/s²)', min: -1e6, socket: 'acceleration' }
const velocity: FieldProfile = { label: 'Target velocity (m/s)', min: -1e6, socket: 'velocity' }
const drag: FieldProfile = { label: 'Drag (1/s)', min: 0, socket: 'drag' }

/** Field membership and common kernel bounds. Wind's inactive mode owns
 * dormant alternatives so switching its type preserves existing tracks. */
function fieldsForNode(node: ParticleGraphNode): Partial<Record<ParticleAnimatedField, FieldProfile>> {
  switch (node.kind) {
    case 'source.emitRate': case 'source.emitMesh': return { rate }
    case 'state.initialize': return { lifetimeSeconds: lifetime, lifetimeMinSeconds: lifetimeMin, lifetimeMaxSeconds: lifetimeMax }
    case 'state.setLifetime': return { lifetimeSeconds: { ...lifetime, socket: 'lifetime' } }
    case 'field.gravity': return { acceleration }
    case 'field.wind': return { acceleration, velocity, drag }
    case 'field.drag': return { drag }
    default: return {}
  }
}

/** Resolve registered fields only, with optional unkeyed lifetime endpoints
 * reading the existing literal. No defaults are added to portable old graphs.
 * This counterpart to layer authoring also accepts compiled simulation inputs. */
export function particleParameterChannelsForSource(source: ParticleSimulationSource, graphActive = true): ParticleParameterChannel[] {
  if (source.asset.topology.spatialMode !== 'plane2d') return []
  const connected = new Set(source.asset.topology.links.map(link => link.to.node + '.' + link.to.port))
  const channels: ParticleParameterChannel[] = []
  for (const node of source.asset.topology.nodes) {
    const fields = fieldsForNode(node)
    const parameters = { ...defaultParticleParameters(node.kind as Parameters<typeof defaultParticleParameters>[0], 2), ...source.asset.parameters[node.id] }
    for (const field of Object.keys(fields) as ParticleAnimatedField[]) {
      const profile = fields[field]!
      const minimumOrMaximum = field === 'lifetimeMinSeconds' || field === 'lifetimeMaxSeconds'
      const literal = parameters[field] ?? (minimumOrMaximum ? parameters.lifetimeSeconds : undefined)
      const inactiveWindMode = node.kind === 'field.wind' && (field === 'acceleration') === (node.types?.windMode === 'targetVelocity')
      const unusedLifetimeBase = node.kind === 'state.initialize' && field === 'lifetimeSeconds'
        && parameters.lifetimeMinSeconds !== undefined && parameters.lifetimeMaxSeconds !== undefined
      const active = graphActive && !inactiveWindMode && !unusedLifetimeBase && !parameters.helperId
        && (!profile.socket || !connected.has(node.id + '.' + profile.socket))
      const add = (value: number | undefined, axis?: Axis) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return
        channels.push({ nodeId: node.id, field, ...(axis === undefined ? {} : { axis }),
          path: particleParameterPath(node.id, field, axis),
          label: axis === undefined ? profile.label : profile.label.replace(' (', axis === 0 ? ' X (' : ' Y ('),
          value, min: profile.min, max: 1e6, exclusiveMin: profile.exclusiveMin, active })
      }
      if (Array.isArray(literal)) axes.forEach(axis => add(literal[axis], axis))
      else if (typeof literal === 'number') add(literal)
    }
  }
  return channels
}

/** Scene key catalogue for authored 2D graph owners. Independent instances
 * still use their existing runtime/source resolution contract. */
export function particleParameterChannels(layer: Layer): ParticleParameterChannel[] {
  const emitter = layer.particleEmitter
  return emitter?.simulation && !layer.instanceOf
    ? particleParameterChannelsForSource(emitter.simulation, emitter.mode === 'simulation') : []
}

/** Resolve a single address, including a dormant one that may still own keys. */
export function particleParameterChannel(layer: Layer, path: string): ParticleParameterChannel | null {
  return particleParameterAddress(path) ? particleParameterChannels(layer).find(channel => channel.path === path) ?? null : null
}

/** Authored keys remain within the program schema's canonical numeric bounds. */
export function isParticleParameterKeyValue(channel: ParticleParameterChannel, value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value <= channel.max
    && (channel.exclusiveMin ? value > channel.min : value >= channel.min)
}

/** Continuous easing may overshoot. Clamp a finite evaluated sample to the
 * same field bounds while retaining positive duration. */
export function sampleParticleParameter(channel: ParticleParameterChannel, value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(channel.max, Math.max(channel.exclusiveMin ? Number.MIN_VALUE : channel.min, value)) : undefined
}
