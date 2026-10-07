import { ref } from 'vue'
import type { HLJSApi } from 'highlight.js'

let hljsInstance: HLJSApi | null = null
let loadingPromise: Promise<HLJSApi> | null = null

async function loadHljs(): Promise<HLJSApi> {
  if (hljsInstance) return hljsInstance
  if (loadingPromise) return loadingPromise

  loadingPromise = (async () => {
    const [{ default: hljs }, { default: json }, { default: sql }] = await Promise.all([
      import('highlight.js/lib/core'),
      import('highlight.js/lib/languages/json'),
      import('highlight.js/lib/languages/sql')
    ])
    // No highlight.js theme: .hljs-* is coloured from the hl tokens in main.css, in both themes
    hljs.registerLanguage('json', json)
    hljs.registerLanguage('sql', sql)
    hljsInstance = hljs
    return hljs
  })()

  return loadingPromise
}

export function useHighlight() {
  const ready = ref(hljsInstance !== null)

  async function highlight(code: string, language: 'json' | 'sql'): Promise<string> {
    const hljs = await loadHljs()
    ready.value = true
    try {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value
    } catch {
      return escapeHtml(code)
    }
  }

  return { ready, highlight }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
