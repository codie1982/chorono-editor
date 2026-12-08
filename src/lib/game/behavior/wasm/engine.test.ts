import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gameBehaviorReferenceEngine, type GameBehaviorHostStep } from '../engine'
import { compileGameBehaviorProgram } from '../compiler'
import type { GameBehaviorProgramV1, GameBehaviorProgramV2 } from '../program'
import manifest from './behaviorWasmBuild.json'
import { createWasmGameBehaviorEngine } from './engine'

const bytes = readFileSync(new URL('../../../../../public/game/chorono-behavior.wasm', import.meta.url))
const program: GameBehaviorProgramV1 = {
  version: 1,
  id: 'control-flow-fixture',
  entries: { enter: 0 },
  nodeIds: ['switch', 'test', 'yes', 'no'],
  instructions: [
    { type: 'toggleSwitch', opcode: 1, next: 1 },
    { type: 'branchSwitch', opcode: 2, ifTrue: 2, ifFalse: 3 },
    { type: 'hint', opcode: 6, text: 'yes' },
    { type: 'hint', opcode: 6, text: 'no' },
  ],
}

describe('C++ Game behavior WASM kernel', () => {
  it('loads pinned C++ bytes and visits the true and false paths using staged state', async () => {
    const source = readFileSync(new URL('./behavior_vm.cpp', import.meta.url))
    expect(`sha256-${createHash('sha256').update(bytes).digest('base64')}`).toBe(manifest.integrity)
    expect(createHash('sha256').update(source).digest('hex')).toBe(manifest.sourceSha256)
    const wasm = await createWasmGameBehaviorEngine(bytes)
    for (const engine of [wasm, gameBehaviorReferenceEngine]) for (const initiallyOn of [false, true]) {
      let stagedSwitch = initiallyOn
      const visited: number[] = []
      const result = engine.run(program, 0, 4, pc => {
        visited.push(pc)
        if (pc === 0) stagedSwitch = !stagedSwitch
        return pc === 1 && stagedSwitch ? 1 : 0
      })
      expect(visited).toEqual([0, 1, initiallyOn ? 3 : 2])
      expect(result).toEqual({ kind: 'complete', executed: 3 })
    }
  })

  it('reports the first unexecuted PC for budget and rejects mismatched opcodes', async () => {
    const wasm = await createWasmGameBehaviorEngine(bytes)
    const corrupt = { ...program, instructions: [{ type: 'hint', opcode: 2, text: 'bad' }] } as unknown as GameBehaviorProgramV1
    for (const engine of [wasm, gameBehaviorReferenceEngine]) {
      const visited: number[] = []
      expect(engine.run(program, 0, 1, pc => { visited.push(pc); return 0 })).toEqual({ kind: 'budget', executed: 1, pc: 1 })
      expect(engine.run(corrupt, 0, 0, pc => { visited.push(pc); return 0 })).toEqual({ kind: 'invalid', executed: 0, pc: 0 })
      expect(visited).toEqual([0])
    }
  })

  it('runs a typed V2 branch and hinge action while ABI2 still accepts V1', async () => {
    const wasm = await createWasmGameBehaviorEngine(bytes)
    const typed = compileGameBehaviorProgram({
      version: 2, id: 'typed-door', name: 'Door', entries: { overlap: 'branch' },
      nodes: [
        { id: 'branch', type: 'branchCondition', ifTrue: 'hinge', mode: 'rising' },
        { id: 'hinge', type: 'moveHinge', mode: 'openOnce', durationTicks: 30 },
      ],
      dataNodes: [{ id: 'condition', type: 'booleanConstant', value: true }],
      dataLinks: [{ from: { nodeId: 'condition', pinId: 'result' }, to: { nodeId: 'branch', pinId: 'condition' } }],
    })
    const malformedV1 = { ...typed, version: 1 } as unknown as GameBehaviorProgramV1
    const withoutTrue = { ...typed, instructions: [{ ...typed.instructions[0], ifTrue: undefined }, typed.instructions[1]] } as GameBehaviorProgramV2
    for (const engine of [wasm, gameBehaviorReferenceEngine]) {
      const visited: number[] = []
      expect(engine.run(typed, 0, 2, pc => { visited.push(pc); return pc === 0 ? 1 : 0 })).toEqual({ kind: 'complete', executed: 2 })
      expect(visited).toEqual([0, 1])
      expect(engine.run(typed, 0, 2, () => 0)).toEqual({ kind: 'complete', executed: 1 })
      expect(engine.run(withoutTrue, 0, 2, () => 1)).toEqual({ kind: 'complete', executed: 1 })
      expect(engine.run(malformedV1, 0, 2, () => 1)).toEqual({ kind: 'invalid', executed: 0, pc: 0 })
    }
  })

  it('executes Pause Game as a V2 action and continues through its successor', async () => {
    const wasm = await createWasmGameBehaviorEngine(bytes)
    const typed = compileGameBehaviorProgram({
      version: 2, id: 'pause-fixture', name: 'Pause', entries: { interact: 'pause' },
      nodes: [{ id: 'pause', type: 'pauseGame', next: 'tip' }, { id: 'tip', type: 'hint', text: 'Continue validation' }],
      dataNodes: [], dataLinks: [],
    })
    expect(typed.instructions[0]).toEqual({ type: 'pauseGame', opcode: 12, next: 1 })
    const malformedV1 = { ...typed, version: 1 } as unknown as GameBehaviorProgramV1
    for (const engine of [wasm, gameBehaviorReferenceEngine]) {
      const visited: number[] = []
      expect(engine.run(typed, 0, 2, pc => { visited.push(pc); return 0 })).toEqual({ kind: 'complete', executed: 2 })
      expect(visited).toEqual([0, 1])
      expect(engine.run(malformedV1, 0, 2, pc => { visited.push(pc); return 0 })).toEqual({ kind: 'invalid', executed: 0, pc: 0 })
      expect(visited).toEqual([0, 1])
    }
  })

  it('leaves no active host after a throw, rejects an invalid result and can halt successfully', async () => {
    const wasm = await createWasmGameBehaviorEngine(bytes)
    const failure = new Error('first host fault')
    expect(() => wasm.run(program, 0, 3, () => { throw failure })).toThrow(failure)
    expect(wasm.run(program, 0, 3, () => 3 as GameBehaviorHostStep)).toEqual({ kind: 'invalid', executed: 1, pc: 0 })
    expect(wasm.run(program, 0, 3, () => 2)).toEqual({ kind: 'complete', executed: 1 })
  })

  it('rejects malformed bytes or a valid module with a foreign ABI', async () => {
    await expect(createWasmGameBehaviorEngine(Uint8Array.of(1))).rejects.toThrow()
    const emptyModule = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)
    await expect(createWasmGameBehaviorEngine(emptyModule)).rejects.toThrow('import/export ABI')
  })
})
