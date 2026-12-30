import type { PlayerFacts, PlayerGame, PlayerProfile, Role } from './types'

/** What people paste from the client: "Name#TAG", sometimes with invisible direction marks. No tag means the own region's. */
export function parseRiotId(text: string, defaultTag: string): { gameName: string; tagLine: string } | null {
  const clean = text.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim()
  const cut = clean.lastIndexOf('#')
  const gameName = (cut < 0 ? clean : clean.slice(0, cut)).trim()
  const tagLine = (cut < 0 ? defaultTag : clean.slice(cut + 1)).trim()
  return gameName && tagLine && gameName.length <= 32 && tagLine.length <= 16 ? { gameName, tagLine } : null
}

export interface PlayerSummary {
  games: number
  wins: number
  kda: { k: number; d: number; a: number; ratio: number }
  csPerMin: number
  champions: { championId: number; games: number; wins: number; kda: number; csPerMin: number }[]
  roles: { role: Role; games: number }[]
  /** games in a row with the same result, newest first; negative for losses */
  streak: number
}

export function summarize(all: PlayerGame[]): PlayerSummary {
  const list = all.filter((g) => !g.remake)
  const stats = (xs: PlayerGame[]) => {
    const n = Math.max(1, xs.length), sum = (f: (g: PlayerGame) => number) => xs.reduce((t, g) => t + f(g), 0)
    const k = sum((g) => g.kills) / n, d = sum((g) => g.deaths) / n, a = sum((g) => g.assists) / n
    return { games: xs.length, wins: xs.filter((g) => g.win).length, k, d, a, kda: (k + a) / Math.max(1, d), csPerMin: sum((g) => g.cs / Math.max(1, g.duration / 60)) / n }
  }
  const group = <K>(key: (g: PlayerGame) => K) => list.reduce((m, g) => m.set(key(g), [...(m.get(key(g)) ?? []), g]), new Map<K, PlayerGame[]>())
  const s = stats(list)
  let run = 0
  while (run < list.length && list[run].win === list[0].win) run++
  return {
    games: s.games, wins: s.wins, kda: { k: s.k, d: s.d, a: s.a, ratio: s.kda }, csPerMin: s.csPerMin,
    champions: [...group((g) => g.championId)].map(([championId, xs]) => { const c = stats(xs); return { championId, games: c.games, wins: c.wins, kda: c.kda, csPerMin: c.csPerMin } }).sort((a, b) => b.games - a.games || b.wins - a.wins),
    roles: [...group((g) => g.role)].flatMap(([role, xs]) => (role ? [{ role, games: xs.length }] : [])).sort((a, b) => b.games - a.games),
    streak: list.length ? (list[0].win ? run : -run) : 0
  }
}

const SR_QUEUES = new Set([400, 420, 430, 440, 480, 490, 700])
/** The same facts the smurf detector collects, from an already loaded profile. */
export const factsOf = (p: PlayerProfile, games: PlayerGame[]): PlayerFacts => ({
  level: p.level, rank: p.solo, games: games.filter((g) => SR_QUEUES.has(g.queueId) && !g.remake).slice(0, 20)
})
