/** The legacy gradient line in local pixels. Angles are clockwise degrees.
 * Width and height scale the horizontal and vertical components independently,
 * matching the renderer on non-square paint boxes. */
export function linearGradientAxis(box: { x: number; y: number; width: number; height: number }, angleDeg: number) {
  const angle = angleDeg * Math.PI / 180
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const dx = Math.cos(angle) * box.width / 2, dy = Math.sin(angle) * box.height / 2
  return { center, start: { x: center.x - dx, y: center.y - dy }, end: { x: center.x + dx, y: center.y + dy } }
}
