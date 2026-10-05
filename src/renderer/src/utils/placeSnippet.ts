import { insertPlacement, type Cursor } from './insertPlacement'
import { toMonacoSnippet } from '@shared/snippets'

/**
 * A snippet for Monaco's snippet insert, placed by the same rules as an answer's code: over a
 * selection, at a line boundary with a newline on the open side, or on its own line below a
 * statement the cursor is inside. The newline is plain text; only the code is snippet syntax.
 */
export function placeSnippet(
  cursor: Cursor,
  code: string
): { where: 'selection' | 'cursor' | 'lineEnd'; text: string } {
  const placed = insertPlacement(cursor, code)
  const lead = placed.text.startsWith('\n') && !code.startsWith('\n') ? '\n' : ''
  const tail = placed.text.endsWith('\n') && !code.endsWith('\n') ? '\n' : ''
  return { where: placed.where, text: `${lead}${toMonacoSnippet(code)}${tail}` }
}
