import type { AIModelInfo } from '@shared/types'

/** Decisions about which model to use, kept pure so the panel and Preferences agree. */

// "mini" must not match "gemini": the word is a whole token or a dash-suffixed one
const SMALLER = /(^|[\s_-])(haiku|mini|flash)([\s_-]|$)/i

/** A rate limit's way out: the first listed model that looks smaller and is not the current one */
export function pickSmallerModel(listed: AIModelInfo[], current: string): string | null {
  const hit = listed.find((m) => m.id !== current && SMALLER.test(`${m.id} ${m.displayName ?? ''}`))
  return hit?.id ?? null
}

/** After switching provider: keep the model if the new provider lists it, else its first model; an empty list keeps the current one */
export function modelAfterProviderSwitch(listed: AIModelInfo[], current: string): string {
  if (listed.length === 0) return current
  return listed.some((m) => m.id === current) ? current : listed[0].id
}
