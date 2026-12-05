'use client'

import type { ComponentProps } from 'react'
import { shortcutRegistry } from '@/lib/shortcuts'
import { uvAtlasShortcutId, type UvAtlasShortcut } from '@/lib/model3d/uv/uvAtlasShortcuts'
import { EditIconButton } from '@/components/editorGeometry/EditIconButton'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelToolIcon } from '../ModelViewportTools'

const uvIcons = {
  point: 'M3 17 10 4l7 13H3m7-13v.01M3 17v.01m14 0v.01',
  edge: 'M3 16 9 5l8 11H3m0 0 6-11',
  face: 'm3 16 6-11 8 11H3Z',
  island: 'M2 14 5 4l6 4-2 9-7-3Zm11 2 1-9 4 3v6h-5Z',
  pin: 'm11 3 6 6m-6-6-2 5-4 3v2l2 2h2l3-4 5-2m-10 6-4 4',
  unpin: 'm11 3 6 6m-6-6-2 5-4 3m4 4 3-4 5-2M2 3l16 15',
  weld: 'M3 10h4m-2-2 2 2-2 2m12-2h-4m2-2-2 2 2 2M10 5v2m0 6v2m-1-5h2',
  apply: 'm4 10 4 4 8-8',
  cancel: 'm5 5 10 10M15 5 5 15',
  marquee: 'M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5',
  circleMarquee: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  lasso: 'M6 14c-3-1-4-5-1-8 3-4 10-4 12 0 3 5-3 9-8 7m-1 0c-6 2-3 6 0 4 2-2 1-4 0-4Z',
  eye: 'M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5Zm10 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
} as const

type IconName = keyof typeof uvIcons | ComponentProps<typeof WelcomeIcon>['name'] | 'select' | 'move' | 'rotate' | 'scale'

/** Use the common dock-aware icon action and accessible description. Atlas
 * vertex, seam and fill cues share the 3D viewport's line weight. */
export function ModelUvAction({ icon, shortcut, hint, ...button }: Omit<ComponentProps<typeof EditIconButton>, 'icon'> & {
  icon: IconName
  shortcut?: UvAtlasShortcut
}) {
  const glyph = icon === 'move' || icon === 'rotate' || icon === 'scale' || icon === 'select' ? <ModelToolIcon kind={icon} />
    : icon in uvIcons ? <svg width="17" height="17" viewBox="0 0 20 20" fill={icon === 'face' ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={icon === 'edge' || icon === 'point' ? 2 : 1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={uvIcons[icon as keyof typeof uvIcons]} strokeDasharray={icon === 'circleMarquee' ? '2 2' : undefined} />
      {icon === 'point' && <circle cx="10" cy="4" r="2.5" fill="currentColor" />}
    </svg> : <WelcomeIcon name={icon as ComponentProps<typeof WelcomeIcon>['name']} size={17} />
  const id = shortcut && uvAtlasShortcutId(shortcut)
  const chord = id ? shortcutRegistry.displayString(id).replace(/^escape$/, 'Escape') : ''
  return <EditIconButton {...button} icon={glyph} hint={chord ? `${hint ?? ''} Shortcut: ${chord}.` : hint}
    data-uv-shortcut={id} aria-keyshortcuts={chord ? chord.replaceAll(' ', '') : undefined} />
}
