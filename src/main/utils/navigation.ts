/**
 * Decisions about where the app window may navigate and which links may be
 * handed to the system. The window must only ever show the app's own page:
 * any other page loaded in it would get the preload API.
 */

// Schemes that are safe to open with the default browser or mail client
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function isSafeExternalUrl(url: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}

/**
 * True when `url` is the app's own page. Query and hash are ignored.
 */
export function isAppUrl(url: string, appUrl: string): boolean {
  try {
    const target = new URL(url)
    const appPage = new URL(appUrl)
    return (
      target.protocol === appPage.protocol &&
      target.host === appPage.host &&
      target.pathname === appPage.pathname
    )
  } catch {
    return false
  }
}
