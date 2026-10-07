/** WCAG 2 relative luminance contrast between two #rrggbb colours. */
function channel(v: number): number {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(channel)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** `color` at `pct` (0–1) laid over `bg`, as color-mix(in srgb) does. */
export function over(color: string, bg: string, pct: number): string {
  const c = rgb(color)
  const b = rgb(bg)
  return (
    '#' +
    c
      .map((v, i) =>
        Math.round(v * pct + b[i] * (1 - pct))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}
