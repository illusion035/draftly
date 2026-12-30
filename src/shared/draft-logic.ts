import { assignRoles } from './assign'
import { ROLES, type BanSuggestion, type Role, type RunePage, type Suggestion } from './types'

export interface MetaRow { championId: number; games: number; wins: number; tier: number }
export type Meta = Record<Role, MetaRow[]>
/** wins are from the point of view of the champion the table belongs to */
export interface CounterRow { championId: number; games: number; wins: number }
export interface MyRecord { games: number; wins: number; points: number }

/** Win rate pulled toward `prior` when the sample is small, so 3 wins of 3 is not "100%". */
export const shrink = (wins: number, games: number, prior: number, weight: number) =>
  (wins + prior * weight) / (games + weight)

export function guessRoles(championIds: number[], meta: Meta): Role[] {
  const games = (id: number, role: Role) => meta[role].find((r) => r.championId === id)?.games ?? 0
  return assignRoles(championIds, (id, role) => {
    const all = ROLES.reduce((t, r) => t + games(id, r), 0)
    return Math.log((all ? games(id, role) / all : 0.2) + 0.005)
  })
}

export function mainRole(championId: number, meta: Meta): Role | null {
  const best = ROLES.map((role) => ({ role, games: meta[role].find((r) => r.championId === championId)?.games ?? 0 }))
    .sort((a, b) => b.games - a.games)[0]
  return best.games ? best.role : null
}

const MATCHUP_PRIOR = 250
const MASTERY_FULL = 200_000

export function suggestPicks(o: {
  meta: MetaRow[]
  opponentCounters: CounterRow[] | null
  mine: Map<number, MyRecord>
  unavailable: Set<number>
  pickable: Set<number> | null
}): Suggestion[] {
  const known = new Map(o.meta.map((r) => [r.championId, r]))
  return [...known.values()]
    .filter((r) => !o.unavailable.has(r.championId) && (!o.pickable || o.pickable.has(r.championId)))
    .map((r) => {
      const meta = shrink(r.wins, r.games, 0.5, 500)
      const c = o.opponentCounters?.find((x) => x.championId === r.championId)
      const matchup = c?.games ? { games: c.games, winRate: 1 - c.wins / c.games } : null
      const base = c?.games ? shrink(c.games - c.wins, c.games, meta, MATCHUP_PRIOR) : meta
      const mine = o.mine.get(r.championId) ?? { games: 0, wins: 0, points: 0 }
      // Own results matter, but 20 games say little, so their pull is limited.
      const form = shrink(mine.wins, mine.games, 0.5, 12) - 0.5
      const comfort = 0.025 * Math.min(1, mine.points / MASTERY_FULL)
      return {
        championId: r.championId, metaWinRate: r.wins / r.games, matchup, mine,
        isMine: mine.games >= 2 || mine.points >= 40_000,
        score: Math.round(1000 * (base + 0.3 * form + comfort)) / 10
      }
    })
    .sort((a, b) => b.score - a.score)
}

export function suggestBans(counters: CounterRow[], meta: MetaRow[], unavailable: Set<number>): BanSuggestion[] {
  const totalGames = meta.reduce((t, r) => t + r.games, 0) || 1
  return counters
    .filter((c) => c.games >= 100 && !unavailable.has(c.championId))
    .map((c) => {
      const lossRate = 1 - shrink(c.wins, c.games, 0.5, MATCHUP_PRIOR)
      const popularity = (meta.find((r) => r.championId === c.championId)?.games ?? 0) / totalGames
      return { championId: c.championId, lossRate: 1 - c.wins / c.games, games: c.games, weight: (lossRate - 0.5) * Math.sqrt(popularity) }
    })
    .filter((b) => b.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5)
    .map(({ weight: _, ...b }) => b)
}

/** Best distinct rune pages: win rate corrected for sample size, ignoring pages almost nobody runs. */
export function rankRunes(pages: RunePage[], limit = 3): RunePage[] {
  const valid = pages.filter((p) => p.perks.length === 9 && p.games > 0 && p.perks.every(Number.isFinite))
  const total = valid.reduce((t, p) => t + p.games, 0)
  if (!total) return []
  const average = valid.reduce((t, p) => t + p.winRate * p.games, 0) / total
  const value = (p: RunePage) => shrink(p.winRate * p.games, p.games, average, 200)
  const seen = new Set<string>()
  return valid
    .filter((p) => p.games >= total * 0.02)
    .sort((a, b) => value(b) - value(a))
    .filter((p) => {
      const key = p.perks.slice(0, 6).join()
      return !seen.has(key) && !!seen.add(key)
    })
    .slice(0, limit)
}
