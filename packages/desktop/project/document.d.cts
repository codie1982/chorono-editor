export type DocumentKind = 'image' | '2d' | '3d'
export type DocumentRef = { kind: DocumentKind; id: string }
export interface SourceDescriptor {
  kind: DocumentKind | 'project'
  documents: DocumentRef[]
  start?: DocumentRef
}
export function describeDocument(value: unknown): SourceDescriptor & { reason: string }
export function withSourceInfo<T extends object>(value: T, editorVersion: string, preferred?: DocumentRef): T & {
  choronoSource: SourceDescriptor & { version: 1; editorVersion: string }
}
