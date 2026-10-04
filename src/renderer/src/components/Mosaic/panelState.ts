export type PanelState = 'off' | 'strip' | 'empty' | 'collapsed' | 'open'

/** One state per panel; the first rule that applies wins. */
export function panelState(input: {
  off: boolean
  expandedSelf: boolean
  expandedElsewhere: boolean
  count: number
  collapsed: boolean
  hasContent?: boolean // zero numbered rows but something to show (a failed run, printed text)
}): PanelState {
  if (input.off) return 'off'
  if (input.expandedSelf) return 'open'
  if (input.expandedElsewhere) return 'strip'
  if (input.count === 0 && !input.hasContent) return 'empty'
  if (input.collapsed) return 'collapsed'
  return 'open'
}
