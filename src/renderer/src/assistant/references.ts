import type { ExecutionResult } from '@shared/types'

/**
 * The model points at what the user sees with `[query 1]`, `[request 1]`, `[#2]`, `[line 5]`
 * or `[file app/Models/User.php]` (the system prompt asks for exactly that). After the answer's
 * HTML is sanitized, every token that resolves against the ledger's run becomes a chip button;
 * a token that points at nothing stays as the text the model wrote.
 */
export interface ReferenceScope {
  queries: number // how many queries the run made
  requests: number
  blocks: number[] // the numbered results it has
  lines: number // lines of the code that ran
  hasFile: (path: string) => boolean // a project-relative path the app can open
}

export type Reference =
  | { kind: 'query' | 'request' | 'block' | 'line'; n: number }
  | { kind: 'file'; path: string }

const TOKEN = /\[(query|request|line) (\d+)\]|\[#(\d+)\]|\[file ([^\]\s]+)\]/g
// Text inside these never gets a chip: code the model quoted, links, our own buttons
const SKIP = new Set(['CODE', 'PRE', 'A', 'BUTTON'])

function resolve(m: RegExpExecArray, scope: ReferenceScope): { ref: string; label: string } | null {
  if (m[1]) {
    const n = Number(m[2])
    if (n < 1) return null
    if (m[1] === 'query' && n <= scope.queries) return { ref: `query:${n}`, label: `query ${n}` }
    if (m[1] === 'request' && n <= scope.requests) {
      return { ref: `request:${n}`, label: `request ${n}` }
    }
    if (m[1] === 'line' && n <= scope.lines) return { ref: `line:${n}`, label: `line ${n}` }
    return null
  }
  if (m[3]) {
    const n = Number(m[3])
    return scope.blocks.includes(n) ? { ref: `block:${n}`, label: `#${n}` } : null
  }
  const path = m[4]
  if (path.includes('..') || path.startsWith('/') || !scope.hasFile(path)) return null
  return { ref: `file:${path}`, label: path }
}

export function parseReferences(html: string, scope: ReferenceScope): string {
  if (!TOKEN.test(html)) return html
  TOKEN.lastIndex = 0
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text)
  for (const node of texts) {
    let skip = false
    for (let el = node.parentElement; el; el = el.parentElement) {
      if (SKIP.has(el.tagName)) {
        skip = true
        break
      }
    }
    if (skip || !node.data.includes('[')) continue
    const frag = document.createDocumentFragment()
    let last = 0
    let any = false
    let m: RegExpExecArray | null
    TOKEN.lastIndex = 0
    while ((m = TOKEN.exec(node.data))) {
      const hit = resolve(m, scope)
      if (!hit) continue
      any = true
      frag.appendChild(document.createTextNode(node.data.slice(last, m.index)))
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'ref-chip'
      button.dataset.ref = hit.ref
      button.textContent = hit.label
      frag.appendChild(button)
      last = m.index + m[0].length
    }
    if (!any) continue
    frag.appendChild(document.createTextNode(node.data.slice(last)))
    node.replaceWith(frag)
  }
  return tpl.innerHTML
}

/** The `data-ref` of a chip back into what it points at */
export function parseRef(ref: string): Reference | null {
  const m = /^(query|request|block|line):(\d+)$/.exec(ref)
  if (m) return { kind: m[1] as 'query' | 'request' | 'block' | 'line', n: Number(m[2]) }
  if (ref.startsWith('file:') && ref.length > 5) return { kind: 'file', path: ref.slice(5) }
  return null
}

/** What the ledger's run and the code can be pointed at */
export function scopeFor(
  result: ExecutionResult | null,
  code: string,
  isProjectFile: (path: string) => boolean
): ReferenceScope {
  return {
    queries: result?.sqlQueries.length ?? 0,
    requests: result?.httpRequests.length ?? 0,
    blocks: result ? result.blocks.flatMap((b) => (b.kind === 'expression' ? [b.index] : [])) : [],
    lines: code ? code.split('\n').length : 0,
    hasFile: isProjectFile
  }
}
