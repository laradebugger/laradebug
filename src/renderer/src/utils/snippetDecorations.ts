import { fieldSpans } from '@shared/snippets'

/** The numbered fields of a snippet's code, as offsets, for the editor's highlight */
export function fieldRanges(code: string): { start: number; end: number }[] {
  return fieldSpans(code)
}
