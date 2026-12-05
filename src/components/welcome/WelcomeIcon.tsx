import type { CSSProperties } from 'react'

const paths = {
  home: 'm3 10 9-7 9 7v10h-6v-6H9v6H3V10Z',
  user: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2',
  box: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10',
  toolbox: 'M3 7h18v13H3zM8 7V4h8v3M3 12h18M8 11v3m8-3v3',
  magnet: 'M5 4v9a7 7 0 0 0 14 0V4h-4v9a3 3 0 0 1-6 0V4H5Zm0 5h4m6 0h4',
  image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 9h.01',
  film: 'M3 5h18v14H3zM7 5v14M17 5v14M3 12h4m10 0h4',
  game: 'M8 8h8c3 0 4 2 5 6s-1 5-3 3l-2-2H8l-2 2c-2 2-4 1-3-3s2-6 5-6Zm0 2v4m-2-2h4m6 0h.01m2 2h.01',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  folder: 'M3 7V5h6l2 2h10v12H3V7Zm0 0h18',
  plus: 'M12 5v14M5 12h14',
  play: 'm9 5 10 7-10 7V5Z',
  pause: 'M8 5v14m8-14v14',
  stepBack: 'M5 5v14m14-14L8 12l11 7V5Z',
  stepForward: 'M19 5v14M5 5l11 7-11 7V5Z',
  record: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  stop: 'M6 6h12v12H6z',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  minus: 'M5 12h14',
  spark: 'M12 2v6m0 8v6M2 12h6m8 0h6M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3',
  filter: 'M3 4h18l-7 8v6l-4 2v-8L3 4Z',
  settings: 'M4 7h16M4 17h16M9 4v6m6 4v6',
  search: 'M15 15l5 5m-3-9a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  layers: 'm12 3 10 5-10 5L2 8l10-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  mosaic: 'M3 3h7v11H3zM3 18h7v3H3zM14 3h7v5h-7zM14 12h7v9h-7z',
  viewport: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  assets: 'M3 4h7l2 2h9v14H3zM8 13h8m-4-4v8',
  audio: 'M9 18V6l12-3v12M9 18c0 3-6 4-6 1s6-4 6-1Zm12-3c0 3-6 4-6 1s6-4 6-1Z',
  font: 'M4 20 12 4l8 16M7 14h10',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8',
  history: 'M3 12a9 9 0 1 1 2 6M3 12V6m0 6h6m3-5v5l3 2',
  export: 'M12 16V3m-5 5 5-5 5 5M4 13v8h16v-8',
  refresh: 'M20 7a9 9 0 0 0-15 2L3 12m0-6v6h6m-5 5a9 9 0 0 0 15-2l2-3m0 6v-6h-6',
  edit: 'm4 16 12-12 4 4L8 20H4zM14 6l4 4',
  copy: 'M8 8h12v13H8zM16 8V3H3v13h5',
  selectAll: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4m-8-8 3 3 5-6',
  clearSelection: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4m-7-11 6 6m0-6-6 6',
  mirror: 'M12 3v18M8.5 6 3 17h5.5V6Zm7 0L21 17h-5.5V6Z',
  cut: 'M5 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm2-5 13 11M7 15l13-11',
  paste: 'M8 5H5v16h14V5h-3M9 3h6l1 4H8l1-4Zm0 9h6m-6 4h6',
  trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  save: 'M4 3h13l4 4v14H3V3Zm3 0v6h9V3M7 21v-8h10v8',
  link: 'm10 14 4-4m-6 7-2 2a4 4 0 0 1-5-5l5-5a4 4 0 0 1 5 0m2 6a4 4 0 0 0 5 0l5-5a4 4 0 0 0-5-5l-2 2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
  panel: 'M3 4h18v16H3zM3 8h18M9 8v12',
  hide: 'M3 5h18v14H3zM8 12h8',
  more: 'M4.5 12h1m6 0h1m6 0h1',
  chevron: 'm9 5 7 7-7 7',
  key: 'm14 5 5 5m-6 6-2-2m-3 3-2-2m-3 6 8-8a5 5 0 1 0-2-2l-8 8v2h2Z',
} as const

/** Small, decorative startup action icons; accessible names belong to their buttons. */
export function WelcomeIcon({ name, size = 20, style }: { name: keyof typeof paths; size?: number; style?: CSSProperties }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>
    <path d={paths[name]} />
  </svg>
}
