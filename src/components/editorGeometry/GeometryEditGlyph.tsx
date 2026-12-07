const paths = {
  vertex: 'M3 17l9-10 9 10M9 4h6v6H9z',
  edge: 'M7 17 17 7M3 16h5v5H3zM16 3h5v5h-5z',
  face: 'M4 18 10 4l10 4v12zM4 18l16-10',
  border: 'M4 4h16v16H4zM8 8h8v8H8z',
  object: 'M4 8v-4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4M8 8h8v8H8z',
  ring: 'M4 6h16M4 12h16M4 18h16M7 4v16m10-16v16',
  loop: 'M4 17l5-9h6l5 9M4 17h16',
  soft: 'M3 19h18M4 17c7 0 5-11 8-11s1 11 8 11',
  weldVertices: 'M5 4l7 7 7-7M9 14h6v6H9z',
  targetWeld: 'M3 12h7m-2-3 3 3-3 3m6-7h6v8h-6z',
  extrudeVertex: 'M4 17h16l-8-9zM12 3v4',
  chamferVertex: 'M5 20V10l5-5h10M5 15l10-10',
  apply: 'm5 12 4 4 10-10',
  deleteFace: 'M3 19 7 5l8 3M15 13l6 6m0-6-6 6M3 19l8 1',
  splitEdge: 'M3 17 10 14m4-4 7-3M10 10h4v4h-4z',
  flipEdge: 'M3 4h18v16H3zM3 4l18 16M15 5l-5 1 1 5',
  fill: 'M4 19 11 4l9 15zM7 17l6-6m-2 7 4-4',
  alignX: 'M12 3v18M6 6h12v4H6zM8 14h8v4H8z',
  alignY: 'M3 12h18M6 6v12h4V6zM14 8v8h4V8z',
  distributeX: 'M3 4v16m18-16v16M6 9h2v6H6zm5 0h2v6h-2zm5 0h2v6h-2z',
  distributeY: 'M4 3h16M4 21h16M9 6h6v2H9zm0 5h6v2H9zm0 5h6v2H9z',
  resetPivot: 'M12 3v5m0 8v5M3 12h5m8 0h5M10 10h4v4h-4z',
  pins: 'm9 4 7 2-1 4 2 5-8-2-3-5 3 1zM10 13l-3 8',
  pinTop: 'M4 6h16M4 18V6m16 12V6M4 18h16M8 3v6m8-6v6',
  pinCorners: 'M4 4h16v16H4zM2 4h4m12 0h4M2 20h4m12 0h4',
  pinBoundary: 'M4 4h16v16H4zM4 12h4m8 0h4M12 4v4m0 8v4',
  depth: 'M6 7h12l-12 10h12M20 3v4m-2-2h4',
} as const

/** Decorative symbols for geometry tools. Their button provides the name and
 * tooltip; SVG strokes follow the editor text color in each state. */
export function GeometryEditGlyph({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}
