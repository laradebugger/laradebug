/** A table's size as the column shows it: exact under 10,000, then 38k, from a million 1.2M */
export function formatCount(n: number | undefined): string {
  if (n === undefined || n < 0) return '—'
  if (n < 10_000) return n.toLocaleString('en-US')
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}
