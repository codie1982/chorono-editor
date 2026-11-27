import type { ModelContent, ModelParameter } from '../content/types'

const channel = /^model3d\.content\.instances\.([a-zA-Z][a-zA-Z0-9_]*)\.nodes\.(n\d+)\.(position|rotation|scale)\.[xyz]$/

/** Accept numeric local node channels with the same instance scope and no native clip owner on the source. */
export function isModelRigWireSource(content: ModelContent, source: string, target: string): boolean {
  const from = channel.exec(source), to = channel.exec(target)
  if (!from || !to || source === target || from[1] !== to[1]) return false
  const instance = content.instances[from[1]]
  return !!instance?.nodes[from[2]] && !instance.native?.channels.some(item => item.nodeId === from[2] && item.field === from[3])
}

/** Validate and order the bounded parameter DAG with source inputs before their consumers. */
export function orderedModelRigParameters(content: ModelContent): readonly ModelParameter[] {
  const parameters = Object.values(content.parameters)
  if (!parameters.some(parameter => parameter.wire !== undefined)) return parameters
  const byTarget = new Map(parameters.map(item => [item.target, item]))
  const ordered: ModelParameter[] = [], done = new Set<string>(), pending = new Set<string>()
  /** Follow only internal parameter dependencies and reject cycles before publication. */
  const visit = (param: ModelParameter) => {
    if (done.has(param.target)) return
    if (pending.has(param.target)) throw new Error('Rig wires cannot form a cycle.')
    pending.add(param.target)
    const wire = param.wire
    if (wire !== undefined) {
      if (param.type !== 'number' || !wire || typeof wire.source !== 'string' || !isModelRigWireSource(content, wire.source, param.target)
        || !Number.isFinite(wire.multiplier) || Math.abs(wire.multiplier) > 1000 || !Number.isFinite(wire.offset) || Math.abs(wire.offset) > 1e6)
        throw new Error('Invalid rig wire. Choose another numeric channel on the same rig.')
      const input = byTarget.get(wire.source)
      if (input) visit(input)
    }
    pending.delete(param.target); done.add(param.target); ordered.push(param)
  }
  for (const param of parameters) visit(param)
  return ordered
}
