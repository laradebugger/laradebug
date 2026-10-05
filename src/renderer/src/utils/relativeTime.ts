const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "12 min ago", "yesterday", "Aug 12": when a project was last opened or a run ran */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const min = Math.floor((now - t) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const today = new Date(now)
  const then = new Date(t)
  // Calendar days on the user's clock, so "yesterday" means yesterday where they are
  const days = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() -
      new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime()) /
      86400000
  )
  if (days === 0) return `${Math.floor(min / 60)} h ago`
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  const label = `${MONTHS[then.getMonth()]} ${then.getDate()}`
  return then.getFullYear() === today.getFullYear() ? label : `${label}, ${then.getFullYear()}`
}
