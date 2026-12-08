import type { GameBehaviorEngine, GameBehaviorHostStep } from '../engine'
import { GAME_BEHAVIOR_NODE_LIMIT, GAME_BEHAVIOR_OPCODES, GAME_BEHAVIOR_PROGRAM_VERSION, isGameBehaviorBranchInstruction } from '../program'

export const GAME_BEHAVIOR_WASM_ABI = 2

const WorkspaceBytes = (2 + GAME_BEHAVIOR_NODE_LIMIT * 3) * 4
const MemoryBytes = 65536
const End = -1
const InvalidWord = -2

/** Write a signed i32 in WASM's little-endian byte order. Invalid external
 * numbers must not wrap to a valid opcode or address. */
function controlWord(value: number): number {
  return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647 ? value : InvalidWord
}

/** An absent edge ends execution. A present edge cannot use the end marker. */
function optionalAddress(value: number | undefined): number {
  return value === undefined ? End : value >= 0 ? controlWord(value) : InvalidWord
}

/** Load the trusted, optionally hash-verified C++ kernel bytes for this host.
 * Each engine owns one synchronous invocation and one fixed memory page. The
 * single import reads or stages an instruction through the caller. Exceptions
 * propagate to the caller and release the invocation so it can discard effects.
 */
export async function createWasmGameBehaviorEngine(bytes: ArrayBuffer | Uint8Array): Promise<GameBehaviorEngine> {
  if (bytes.byteLength === 0 || bytes.byteLength > MemoryBytes) throw new Error('Invalid Game behavior WASM module size.')
  const module = await WebAssembly.compile(new Uint8Array(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)))
  const imports = WebAssembly.Module.imports(module)
  const exports = WebAssembly.Module.exports(module)
  const [operation] = imports
  if (imports.length !== 1 || operation?.module !== 'chorono' || operation.name !== 'visit' || operation.kind !== 'function'
    || exports.length !== 4 || !exports.some(item => item.name === 'memory' && item.kind === 'memory')
    || !['abi', 'workspace', 'run'].every(name => exports.some(item => item.name === name && item.kind === 'function'))) {
    throw new Error('Unsupported Game behavior WASM import/export ABI.')
  }

  let active: ((pc: number) => GameBehaviorHostStep) | undefined
  let activeLength = 0
  const instance = await WebAssembly.instantiate(module, { chorono: { visit(pc: number) {
    if (!active || !Number.isInteger(pc) || pc < 0 || pc >= activeLength) throw new Error('Invalid Game behavior WASM host call.')
    const step = active(pc)
    return step === 0 || step === 1 || step === 2 ? step : InvalidWord
  } } })
  const { memory, abi, workspace, run } = instance.exports
  if (!(memory instanceof WebAssembly.Memory) || memory.buffer.byteLength !== MemoryBytes
    || typeof abi !== 'function' || abi() !== GAME_BEHAVIOR_WASM_ABI
    || typeof workspace !== 'function' || typeof run !== 'function') {
    throw new Error('Unsupported Game behavior WASM ABI version or memory.')
  }
  const startOffset: unknown = workspace()
  if (typeof startOffset !== 'number' || !Number.isInteger(startOffset) || startOffset < 0
    || startOffset % 4 !== 0 || startOffset + WorkspaceBytes > MemoryBytes) {
    throw new Error('Invalid Game behavior WASM workspace.')
  }
  const words = new DataView(memory.buffer, startOffset, WorkspaceBytes)

  return { run(program, start, budget, host) {
    const length = program.instructions.length
    if (active || (program.version !== 1 && program.version !== GAME_BEHAVIOR_PROGRAM_VERSION) || length < 1 || length > GAME_BEHAVIOR_NODE_LIMIT
      || start < 0 || start >= length || controlWord(start) === InvalidWord
      || budget < 0 || controlWord(budget) === InvalidWord) {
      return { kind: 'invalid', executed: 0, pc: start }
    }
    for (let pc = 0; pc < length; pc++) {
      const instruction = program.instructions[pc]
      const branch = instruction && isGameBehaviorBranchInstruction(instruction)
      const offset = 8 + pc * 12
      const expected = instruction && GAME_BEHAVIOR_OPCODES[instruction.type]
      const validOpcode = typeof expected === 'number' && expected === instruction.opcode
        && (program.version === 2 || expected < GAME_BEHAVIOR_OPCODES.branchCondition)
      // Typed host actions share the ordinary action control shape.
      // The ABI 2 VM owns the budget and edges. The visited PC selects the
      // exact validated operation in the host instead of widening the ABI.
      const hostAction = instruction?.type === 'setIKTarget' || instruction?.type === 'clearIKTarget'
        || instruction?.type === 'setParameter' || instruction?.type === 'finishGame' || instruction?.type === 'setGameData'
        || instruction?.type === 'emitHudEvent'
      const opcode = hostAction ? GAME_BEHAVIOR_OPCODES.toggleSwitch
        : instruction?.type === 'branchHudCommand' ? GAME_BEHAVIOR_OPCODES.branchCondition : expected
      words.setInt32(offset, validOpcode ? opcode : InvalidWord, true)
      words.setInt32(offset + 4, optionalAddress(branch ? instruction.ifFalse : instruction?.next), true)
      words.setInt32(offset + 8, branch ? optionalAddress(instruction.ifTrue) : InvalidWord, true)
    }
    activeLength = length
    active = host
    try {
      const status: unknown = run(length, start, budget)
      const executed = words.getInt32(0, true)
      const pc = words.getInt32(4, true)
      if (executed < 0 || executed > budget) throw new Error('Invalid Game behavior WASM result count.')
      if (status === 0) return { kind: 'complete', executed }
      if (status === 1) return { kind: 'budget', executed, pc }
      return { kind: 'invalid', executed, pc }
    } finally {
      active = undefined
      activeLength = 0
    }
  } }
}
