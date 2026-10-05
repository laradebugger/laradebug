import DOMPurify from 'dompurify'

/**
 * Sanitizer for HTML that did not come from this app: AI answers and release
 * notes, after markdown rendering. Anything rendered with v-html from those
 * sources goes through here first.
 */
const purifier = DOMPurify(window)

// Links leave the app: target="_blank" routes the click through the main
// process, which opens it in the default browser instead of navigating the window.
purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

export function sanitizeHtml(html: string): string {
  return purifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'style',
      'meta',
      'link',
      'base',
      'iframe',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'textarea',
      'select'
    ],
    // Only web and mail addresses may be linked; everything else loses its href
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i,
    // No data-* from outside: the app's own chips are told apart by theirs
    ALLOW_DATA_ATTR: false
  })
}
