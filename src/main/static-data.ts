import fs from 'node:fs/promises'
import path from 'node:path'
import type { StaticData } from '../shared/types'

const DD = 'https://ddragon.leagueoflegends.com'
const SHARD_ICONS = 'https://ddragon.leagueoflegends.com/cdn/img/perk-images/StatMods/'
const SHARDS: [number, string, string][] = [
  [5001, 'Health Scaling', 'StatModsHealthPlusIcon.png'],
  [5005, 'Attack Speed', 'StatModsAttackSpeedIcon.png'],
  [5007, 'Ability Haste', 'StatModsCDRScalingIcon.png'],
  [5008, 'Adaptive Force', 'StatModsAdaptiveForceIcon.png'],
  [5010, 'Move Speed', 'StatModsMovementSpeedIcon.png'],
  [5011, 'Health', 'StatModsHealthScalingIcon.png'],
  [5013, 'Tenacity and Slow Resist', 'StatModsTenacityIcon.png']
]

const json = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r.json() as Promise<any>
}

export async function loadStatic(cacheDir: string): Promise<StaticData> {
  const file = path.join(cacheDir, 'static-4.json')
  const cached: StaticData | null = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null)
  try {
    const [version] = await json(`${DD}/api/versions.json`)
    if (cached && cached.version === version) return cached
    const base = `${DD}/cdn/${version}/data/en_US`
    const [champs, runes, items, spells] = await Promise.all(
      ['champion', 'runesReforged', 'item', 'summoner'].map((n) => json(`${base}/${n}.json`))
    )
    const data: StaticData = {
      version,
      champions: Object.values<any>(champs.data).map((c) => ({ id: Number(c.key), key: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      runes: {},
      items: Object.fromEntries(Object.entries<any>(items.data).map(([id, it]) => [id, it.name])),
      finished: Object.entries<any>(items.data)
        .filter(([, it]) => !it.into?.length && it.gold?.purchasable && it.gold.total >= 1600 && !it.tags?.includes('Boots')).map(([id]) => Number(id)),
      prices: Object.fromEntries(Object.entries<any>(items.data).map(([id, it]) => [Number(id), it.gold?.total ?? 0])),
      boots: Object.entries<any>(items.data).filter(([id, it]) => it.tags?.includes('Boots') && id !== '1001').map(([id]) => Number(id)),
      evolved: Object.fromEntries(Object.entries<any>(items.data).filter(([, it]) => it.specialRecipe).map(([id, it]) => [Number(id), it.specialRecipe])),
      spells: Object.fromEntries(Object.values<any>(spells.data).map((s) => [s.key, { name: s.name, icon: s.id }]))
    }
    for (const style of runes) {
      data.runes[style.id] = { id: style.id, name: style.name, icon: `${DD}/cdn/img/${style.icon}` }
      for (const slot of style.slots) for (const r of slot.runes) {
        data.runes[r.id] = { id: r.id, name: r.name, icon: `${DD}/cdn/img/${r.icon}` }
      }
    }
    for (const [id, name, icon] of SHARDS) data.runes[id] = { id, name, icon: SHARD_ICONS + icon }
    await fs.mkdir(cacheDir, { recursive: true })
    await fs.writeFile(file, JSON.stringify(data))
    return data
  } catch (e) {
    if (cached) return cached
    throw e
  }
}
