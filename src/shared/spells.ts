import type { Build } from './types'

export const FLASH = 4
const SMITE = 11

/** left is the D key, right is the F key */
export type FlashSlot = 'left' | 'right'
export type SpellPair = [number, number]

export function placeFlash([a, b]: SpellPair, slot: FlashSlot): SpellPair {
  const wrong = slot === 'left' ? b === FLASH : a === FLASH
  return wrong ? [b, a] : [a, b]
}

/** The two spells for a build in key order, or null when there is nothing safe to set. */
export function spellPair(build: Pick<Build, 'spells' | 'role'>, slot: FlashSlot): SpellPair | null {
  const ids = build.spells?.ids ?? []
  if (ids.length !== 2 || !ids[0] || !ids[1] || ids[0] === ids[1]) return null
  let pair: SpellPair = [ids[0], ids[1]]
  // The statistics must never leave a jungler without Smite, or send a laner off with it.
  if (build.role === 'jungle' && !pair.includes(SMITE)) pair = [pair.includes(FLASH) ? FLASH : pair[0], SMITE]
  if (build.role && build.role !== 'jungle' && pair.includes(SMITE)) return null
  return placeFlash(pair, slot)
}
