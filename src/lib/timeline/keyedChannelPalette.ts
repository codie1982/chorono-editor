/** Visual palette used by the timeline range and its addressed property field.
 * Keep the full native target so toggling panels cannot change its color. */
export function keyedChannelPalette(target: string): { fill: string; border: string } {
  const hue = Array.from(target).reduce((result, char) => (result * 31 + char.charCodeAt(0)) % 360, 0)
  return { fill: `hsl(${hue} 66% 42% / .5)`, border: `hsl(${hue} 74% 73% / .7)` }
}
