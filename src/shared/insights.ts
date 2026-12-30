import { tr, type Pair } from './i18n'
import type { MatchAnalysis, Player, Role } from './types'

export interface Metric {
  id: string
  label: string
  mine: number
  theirs: number
  /** relative edge, positive is good for me */
  edge: number
  format: 'one' | 'percent' | 'gold'
  advice: string
}

export interface ChampionLine { championId: number; games: number; wins: number; kda: number; csPerMin: number; score: number }

export interface Insights {
  games: number
  wins: number
  kda: { k: number; d: number; a: number; ratio: number }
  kp: number
  score: number
  mainRole: Role | null
  lanes: { gapped: number; won: number; even: number; lost: number; gotGapped: number; total: number }
  whenAhead: { games: number; wins: number }
  whenBehind: { games: number; wins: number }
  metrics: Metric[]
  champions: ChampionLine[]
}

export const MIN_GAMES = 5
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

interface Matchup { me: Player; opp: Player; minutes: number }
interface MetricDef {
  id: string; label: Pair; format: Metric['format']; advice: Pair
  get: (p: Player, minutes: number) => number
  lowerIsBetter?: boolean
  /** difference that counts as 100%; defaults to the opponents' average */
  scale?: number
  roles?: (r: Role) => boolean
}

const DEFS: MetricDef[] = [
  { id: 'cs', label: ['CS на минута', 'CS per minute'], format: 'one', get: (p, m) => p.cs / m, roles: (r) => r !== 'support', advice: ['Не изпускай вълни заради безцелни обиколки. Първо избутай вълната, после се движи.', 'Don\'t lose waves to aimless roaming. Push the wave first, then move.'] },
  { id: 'gold14', label: ['Злато в 14-ата минута', 'Gold at 14 minutes'], format: 'gold', get: (p) => p.at14?.gold ?? 0, scale: 5000, advice: ['Губиш още в началото. Играй за сигурен фарм в трудните matchup-и, вместо да търсиш размяна.', 'You fall behind early. Play for safe farm in hard matchups instead of looking for trades.'] },
  { id: 'early', label: ['Смърти до 14-ата минута', 'Deaths before 14 minutes'], format: 'one', get: (p) => p.earlyDeaths, lowerIsBetter: true, advice: ['Преди да избуташ вълната, провери къде е вражеският джънглър и сложи ward.', 'Before you push the wave, check where the enemy jungler is and place a ward.'] },
  { id: 'deaths', label: ['Смърти на мач', 'Deaths per game'], format: 'one', get: (p) => p.deaths, lowerIsBetter: true, advice: ['Умираш по-често от опонентите си. Избягвай страничните лейнове без виждане след 20-ата минута.', 'You die more often than your opponents. Avoid side lanes without vision after 20 minutes.'] },
  { id: 'kp', label: ['Участие в убийства', 'Kill participation'], format: 'percent', get: (p) => p.kp, advice: ['Битките минават без теб. Тръгвай към дракон и барон 40–60 секунди по-рано.', 'Fights happen without you. Start moving to dragon and Baron 40–60 seconds earlier.'] },
  { id: 'dmg', label: ['Дял от щетите на отбора', 'Share of team damage'], format: 'percent', get: (p) => p.damageShare, roles: (r) => r !== 'support', advice: ['Нанасяш по-малко щети от опонента си. Стой жив по-дълго в битките и удряй най-близката безопасна цел.', 'You deal less damage than your opponent. Stay alive longer in fights and hit the closest safe target.'] },
  { id: 'vision', label: ['Vision score на минута', 'Vision score per minute'], format: 'one', get: (p, m) => p.vision / m, advice: ['Слагай trinket-а веднага щом се зареди и чисти вражеските ward-ове преди обекти.', 'Use your trinket as soon as it is up and clear enemy wards before objectives.'] },
  { id: 'pinks', label: ['Control Wards на мач', 'Control Wards per game'], format: 'one', get: (p) => p.controlWards, advice: ['Купувай по един Control Ward при всяко второ връщане в базата.', 'Buy one Control Ward on every second recall.'] }
]

export function buildInsights(all: MatchAnalysis[]): Insights {
  const matches = all.filter((m) => !m.remake)
  const mine = matches.map((m) => ({ m, p: m.players.find((x) => x.pid === m.me)! }))
  const pairs: Matchup[] = mine.flatMap(({ m, p }) => {
    const opp = p.role ? m.players.find((o) => o.role === p.role && o.team !== p.team) : undefined
    return opp ? [{ me: p, opp, minutes: m.duration / 60 }] : []
  })

  const lanes = { gapped: 0, won: 0, even: 0, lost: 0, gotGapped: 0, total: 0 }
  const whenAhead = { games: 0, wins: 0 }
  const whenBehind = { games: 0, wins: 0 }
  for (const { m, p } of mine) {
    const lane = m.lanes.find((l) => l.role === p.role)
    if (!lane) continue
    lanes.total++
    const won = lane.winner === p.team
    if (!lane.winner) lanes.even++
    else {
      if (won) lane.level >= 2 ? lanes.gapped++ : lanes.won++
      else lane.level >= 2 ? lanes.gotGapped++ : lanes.lost++
      const bucket = won ? whenAhead : whenBehind
      bucket.games++
      if (m.win) bucket.wins++
    }
  }

  const metrics = DEFS.flatMap((d): Metric[] => {
    const used = pairs.filter((x) => !d.roles || d.roles(x.me.role!))
    if (used.length < MIN_GAMES) return []
    const a = mean(used.map((x) => d.get(x.me, x.minutes)))
    const b = mean(used.map((x) => d.get(x.opp, x.minutes)))
    const base = d.scale ?? Math.max(b, 0.5 * a, 0.01)
    return [{ id: d.id, label: tr(...d.label), format: d.format, advice: tr(...d.advice), mine: a, theirs: b, edge: ((a - b) / base) * (d.lowerIsBetter ? -1 : 1) }]
  }).sort((a, b) => a.edge - b.edge)

  const byChampion = new Map<number, typeof mine>()
  for (const x of mine) byChampion.set(x.p.championId, [...(byChampion.get(x.p.championId) ?? []), x])
  const champions = [...byChampion].map(([championId, list]): ChampionLine => ({
    championId, games: list.length, wins: list.filter((x) => x.m.win).length,
    kda: mean(list.map((x) => x.p.kills + x.p.assists)) / Math.max(1, mean(list.map((x) => x.p.deaths))),
    csPerMin: mean(list.map((x) => x.p.cs / (x.m.duration / 60))), score: mean(list.map((x) => x.p.score))
  })).sort((a, b) => b.games - a.games || b.wins - a.wins)

  const roleCount = new Map<Role, number>()
  for (const { p } of mine) if (p.role) roleCount.set(p.role, (roleCount.get(p.role) ?? 0) + 1)
  const k = mean(mine.map((x) => x.p.kills)), d = mean(mine.map((x) => x.p.deaths)), a = mean(mine.map((x) => x.p.assists))
  return {
    games: mine.length, wins: mine.filter((x) => x.m.win).length,
    kda: { k, d, a, ratio: (k + a) / Math.max(1, d) }, kp: mean(mine.map((x) => x.p.kp)), score: mean(mine.map((x) => x.p.score)),
    mainRole: [...roleCount].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null,
    lanes, whenAhead, whenBehind, metrics, champions
  }
}
