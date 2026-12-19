declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  /** Three r187 bundles meshoptimizer 1.1, with RegularizeLight. */
  export const MeshoptSimplifier: {
    supported: boolean
    ready: Promise<void>
    simplifyWithAttributes(indices: Uint32Array, positions: Float32Array, stride: number,
      attributes: Float32Array, components: number, weights: number[], locks: Uint8Array | null,
      target: number, error: number, flags: ('LockBorder' | 'RegularizeLight')[]): [Uint32Array, number]
  }
}
