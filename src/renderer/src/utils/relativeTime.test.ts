import { describe, it, expect } from 'vitest'
import { relativeTime } from './relativeTime'

const now = Date.parse('2026-10-05T12:00:00Z')

describe('relativeTime', () => {
  it.each([
    ['2026-10-05T11:59:40Z', 'just now'],
    ['2026-10-05T11:48:00Z', '12 min ago'],
    ['2026-10-05T09:00:00Z', '3 h ago'],
    ['2026-10-04T09:00:00Z', 'yesterday'],
    ['2026-10-02T09:00:00Z', '3 days ago'],
    ['2026-08-12T09:00:00Z', 'Aug 12'],
    ['2025-08-12T09:00:00Z', 'Aug 12, 2025'],
    ['not a date', '']
  ])('%s → %s', (iso, text) => expect(relativeTime(iso, now)).toBe(text))
})
