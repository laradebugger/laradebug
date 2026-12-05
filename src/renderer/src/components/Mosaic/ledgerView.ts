import { ref } from 'vue'

/**
 * How an opened ledger row shows a list of rows: as a table or as the dump. One choice for every
 * row, kept for the session, so switching one row to Dump keeps the next one on Dump too.
 */
export const ledgerRowsView = ref<'table' | 'dump'>('table')
