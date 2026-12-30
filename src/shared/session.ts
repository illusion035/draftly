import type { LpPoint, MatchAnalysis } from './types'

const GAP_MS = 3 * 3600_000

export interface Session { matches: MatchAnalysis[]; wins: number; losses: number; lossStreak: number; startedAt: number; current: boolean }

/** The latest run of games with no break longer than three hours. */
export function lastSession(all: MatchAnalysis[], now = Date.now()): Session | null {
  const list = all.filter((m) => !m.remake).sort((a, b) => b.createdAt - a.createdAt)
  if (!list.length) return null
  const end = (m: MatchAnalysis) => m.createdAt + m.duration * 1000
  const matches = [list[0]]
  for (const m of list.slice(1)) {
    if (matches.at(-1)!.createdAt - end(m) > GAP_MS) break
    matches.push(m)
  }
  const wins = matches.filter((m) => m.win).length
  const firstWin = matches.findIndex((m) => m.win)
  return {
    matches, wins, losses: matches.length - wins, lossStreak: firstWin < 0 ? matches.length : firstWin,
    startedAt: matches.at(-1)!.createdAt, current: now - end(list[0]) < GAP_MS
  }
}

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND']
const DIVISIONS = ['IV', 'III', 'II', 'I']

/** Rank as one number, 100 per division, so progress can be drawn on a single axis. */
export function absoluteLp(r: { tier: string; division: string; lp: number }): number {
  const tier = TIERS.indexOf(r.tier)
  return tier < 0 ? TIERS.length * 400 + r.lp : tier * 400 + Math.max(0, DIVISIONS.indexOf(r.division)) * 100 + r.lp
}

export function lpName(value: number): string {
  if (value >= TIERS.length * 400) return 'Master+'
  const tier = TIERS[Math.max(0, Math.floor(value / 400))]
  return `${tier[0]}${tier.slice(1).toLowerCase()} ${DIVISIONS[Math.floor((Math.max(0, value) % 400) / 100)]}`
}

/** LP won or lost since `from`; null unless there are snapshots on both sides of that moment. */
export function lpChange(points: LpPoint[], from: number): number | null {
  const before = points.filter((p) => p.at <= from).at(-1)
  const last = points.at(-1)
  return before && last && last.at > from ? absoluteLp(last) - absoluteLp(before) : null
}
