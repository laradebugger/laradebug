import { Marked } from 'marked'
import hljs from 'highlight.js/lib/core'
import php from 'highlight.js/lib/languages/php'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import sql from 'highlight.js/lib/languages/sql'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import xml from 'highlight.js/lib/languages/xml'
import { sanitizeHtml } from '../utils/safeHtml'
import { escapeHtml } from '../utils/highlight'

// The languages an answer's blocks are likely to be in
hljs.registerLanguage('php', php)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('xml', xml)

// Fenced blocks are split out before rendering (assistant/answer.ts), so marked sees text only
const marked = new Marked()

/** A text segment of an answer: markdown → HTML the app may show (sanitized) */
export function renderMarkdown(markdown: string): string {
  return sanitizeHtml(marked.parse(markdown) as string)
}

/** A code segment, coloured when the language is known, escaped otherwise */
export function highlightCode(code: string, language: string): string {
  if (language && hljs.getLanguage(language)) {
    try {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value
    } catch {
      // fall through to plain text
    }
  }
  return escapeHtml(code)
}
