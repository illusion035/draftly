import type { Build, StaticData } from './types'

/** Two builds with the same key put the same thing in the shop. */
export const itemKey = (b: Build) => [b.championId, b.opponentId, b.role, b.starter?.ids, b.core?.ids, b.bootOptions, b.later].join('|')

/** Counts an item as owned also after it has turned into its stronger form. */
export const owns = (items: number[], id: number, stat: Pick<StaticData, 'evolved'>) => items.some((x) => x === id || stat.evolved[x] === id)

/** The next thing to buy: core items in order, with boots after the first one, then the later items. */
export function nextItem(b: Build, items: number[], stat: Pick<StaticData, 'boots' | 'evolved'>): number | null {
  const has = (id: number) => owns(items, id, stat)
  const core = b.core?.ids ?? []
  const [first, ...rest] = core
  const boots = b.bootOptions.length && !items.some((id) => stat.boots.includes(id)) ? [b.bootOptions[0]] : []
  return [...(first ? [first] : []), ...boots, ...rest, ...b.later].find((id) => !has(id)) ?? null
}
