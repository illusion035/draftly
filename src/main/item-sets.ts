import { randomUUID } from 'node:crypto'
import { tr } from '../shared/i18n'
import type { Build } from '../shared/types'
import type { Lcu } from './lcu'

const PREFIX = 'Draftly'
const CONTROL_WARD = 2055
const POTION = 2003

/** The set shown in the in-game shop, tied to one champion and map. */
export function toItemSet(build: Build, aram: boolean, names: { me: string; opponent: string | null }): any {
  const blocks: { title: string; ids: number[] }[] = []
  const add = (title: string, ids: number[] | undefined) => { if (ids?.length) blocks.push({ title, ids }) }
  const skills = build.skillOrder.length ? ` (${build.skillOrder.join(' > ')})` : ''
  add(tr('Начало', 'Start') + skills, build.starter?.ids)
  add(tr('Основни предмети, по ред', 'Core items, in order'), build.core?.ids)
  add(tr('Обувки', 'Boots'), build.bootOptions)
  add(names.opponent && build.laterVersus ? tr(`Следващи срещу ${names.opponent}`, `Next against ${names.opponent}`) : tr('Следващи предмети', 'Next items'), build.later)
  add(tr('При всяко връщане', 'On every recall'), aram ? [POTION] : [CONTROL_WARD, POTION])
  return {
    uid: randomUUID(), title: `${PREFIX}: ${names.me}${names.opponent ? ` vs ${names.opponent}` : ''}`, mode: 'any', map: 'any', type: 'custom', sortrank: 0, startedFrom: 'blank',
    associatedChampions: [build.championId], associatedMaps: [aram ? 12 : 11], preferredItemSlots: [],
    blocks: blocks.map((b) => ({ type: b.title, hideIfSummonerSpell: '', showIfSummonerSpell: '', items: count(b.ids) }))
  }
}

/** The client wants each item once, with a count. */
function count(ids: number[]): { id: string; count: number }[] {
  const n = new Map<number, number>()
  for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1)
  return [...n].map(([id, c]) => ({ id: String(id), count: c }))
}

/** Keeps exactly one set of ours. Sets the player made are sent back exactly as they were. */
export async function applyItemSet(lcu: Lcu, set: any): Promise<void> {
  const me = await lcu.get('/lol-summoner/v1/current-summoner')
  const url = `/lol-item-sets/v1/item-sets/${me.summonerId}/sets`
  const all = await lcu.get(url)
  // Without a real list there is no telling what we would erase.
  if (!Array.isArray(all?.itemSets)) throw new Error(tr('Клиентът не даде списъка с предмети.', 'The client did not return the item sets.'))
  const own = all.itemSets.filter((s: any) => !String(s.title).startsWith(`${PREFIX}:`))
  await lcu.request('PUT', url, { ...all, itemSets: [...own, set] })
}
