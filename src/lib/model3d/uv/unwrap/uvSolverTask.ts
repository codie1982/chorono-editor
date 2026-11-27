import type { UvRelaxRequest, UvRelaxResult } from './relaxModelUv'
import type { UvUnwrapRequest, UvUnwrapResult } from './unwrapModelUv'

export type UvSolverRequest =
  | { readonly kind: 'unwrap'; readonly request: UvUnwrapRequest }
  | { readonly kind: 'relax'; readonly request: UvRelaxRequest }

export type UvSolverResult =
  | { readonly kind: 'unwrap'; readonly solve: UvUnwrapResult }
  | { readonly kind: 'relax'; readonly solve: UvRelaxResult }
