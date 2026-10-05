/**
 * An answer as the thread renders it: text segments (markdown) and code segments (fenced
 * blocks) in order, so every block becomes a component with its own buttons and stays where
 * the model put it.
 */
export type AnswerSegment =
  | { kind: 'text'; markdown: string }
  | {
      kind: 'code'
      code: string
      language: string
      file: string | null // ```php:app/Models/User.php names the file the block is for
      open: boolean // false while the fence has not closed yet (still streaming)
    }

// A fence: three or more backticks or tildes, indented or not (a list item indents its fences),
// a language, `:path` for a file
const FENCE = /^(\s*)(`{3,}|~{3,})([\w+-]*)(?::(\S+))?\s*$/

export function splitAnswer(content: string): AnswerSegment[] {
  const out: AnswerSegment[] = []
  const lines = content.split('\n')
  let text: string[] = []
  let i = 0
  const flushText = (): void => {
    const markdown = text.join('\n').trim()
    if (markdown) out.push({ kind: 'text', markdown })
    text = []
  }
  while (i < lines.length) {
    const open = FENCE.exec(lines[i])
    if (!open) {
      text.push(lines[i++])
      continue
    }
    flushText()
    const indent = open[1].length
    const fence = open[2]
    const language = (open[3] || 'plaintext').toLowerCase()
    const file = open[4] ?? null
    const code: string[] = []
    let closed = false
    i++
    while (i < lines.length) {
      if (lines[i].trim() === fence) {
        closed = true
        i++
        break
      }
      // The fence's own indentation is not part of the code
      code.push(indent ? lines[i].replace(new RegExp(`^\\s{0,${indent}}`), '') : lines[i])
      i++
    }
    out.push({ kind: 'code', code: code.join('\n'), language, file, open: closed })
  }
  flushText()
  return out
}

/** Whitespace-collapsed, so a block matches the run of its code whatever the indentation */
export const normalizeCode = (code: string): string => code.trim().replace(/\s+/g, ' ')

/** `claude-sonnet-4-5-20250929` → `sonnet`; ids without a Claude family name stay as they are */
export function shortModel(id: string): string {
  const m = /\b(opus|sonnet|haiku)\b/.exec(id)
  return m ? m[1] : id
}
