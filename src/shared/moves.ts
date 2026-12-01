import type { SpecialUse } from './types'

/** Delete on a message already in the Bin removes it for good, with no Undo. */
export const deletesForever = (from: SpecialUse | null | undefined): boolean => from === 'trash'
