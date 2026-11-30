import type { CSSProperties } from 'react'

const paths = {
  home: 'm3 10 9-7 9 7v10h-6v-6H9v6H3V10Z',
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
  layers: 'm12 3 10 5-10 5L2 8l10-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  key: 'm14 5 5 5m-6 6-2-2m-3 3-2-2m-3 6 8-8a5 5 0 1 0-2-2l-8 8v2h2Z',
} as const

/** Small, decorative startup action icons; accessible names belong to their buttons. */
export function WelcomeIcon({ name, size = 20, style }: { name: keyof typeof paths; size?: number; style?: CSSProperties }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>
    <path d={paths[name]} />
  </svg>
}
