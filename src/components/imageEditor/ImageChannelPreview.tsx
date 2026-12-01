export type ImageViewChannel = 'rgba' | 'r' | 'g' | 'b' | 'a'

export const imageViewChannels = [
  ['rgba', 'RGBA'], ['r', 'Kırmızı'], ['g', 'Yeşil'], ['b', 'Mavi'], ['a', 'Alfa'],
] as const satisfies readonly (readonly [ImageViewChannel, string])[]

/** The optical channel view touches display CSS only. Clean canvas bytes,
 * document recipes, the texture binding and exporters keep RGBA. */
export function ImageChannelPreview({ id, channel }: { id: string; channel: Exclude<ImageViewChannel, 'rgba'> }) {
  const row = ['r', 'g', 'b', 'a'].map(key => Number(key === channel)).join(' ') + ' 0'
  return <svg aria-hidden="true" width="0" height="0" style={{ position: 'absolute' }}>
    <defs><filter id={id} colorInterpolationFilters="sRGB">
      <feColorMatrix type="matrix" values={`${row} ${row} ${row} 0 0 0 ${channel === 'a' ? '0 1' : '1 0'}`} />
    </filter></defs>
  </svg>
}
