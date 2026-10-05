/**
 * Where code from an answer lands in the editor. A selection is replaced; at a line boundary
 * (or on an empty line) the code goes at the cursor with a newline on the open side; a cursor
 * inside a statement puts the code on its own line below rather than splicing it mid-line.
 */
export interface Cursor {
  hasSelection: boolean
  column: number // 1-based
  lineLength: number
}

export function insertPlacement(
  cursor: Cursor,
  code: string
): { where: 'selection' | 'cursor' | 'lineEnd'; text: string } {
  if (cursor.hasSelection) return { where: 'selection', text: code }
  if (cursor.lineLength === 0) return { where: 'cursor', text: code }
  if (cursor.column === 1) return { where: 'cursor', text: `${code}\n` }
  if (cursor.column > cursor.lineLength) return { where: 'cursor', text: `\n${code}` }
  return { where: 'lineEnd', text: `\n${code}` }
}
