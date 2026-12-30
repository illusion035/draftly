import { shrink, type CounterRow } from './draft-logic'
import { tr } from './i18n'
import { ROLES, type LiveGame, type MatchAnalysis, type Role } from './types'

export interface ChampPower {
  championId: number
  role: Role
  winRate: number
  /** win rate by game length; `from` is the start of the span in minutes */
  curve: { from: number; rate: number }[]
  damage: 'ad' | 'ap' | 'mixed' | null
  /** Riot's own 1–3 marks */
  style: { damage: number; durability: number; cc: number; mobility: number } | null
}
export interface LaneMatchup { role: Role; ally: number; enemy: number; winRate: number | null; games: number }
export interface TeamCompare {
  allies: ChampPower[]
  enemies: ChampPower[]
  lanes: LaneMatchup[]
  /** chance to win judged only by the champions, 0–1 for the ally side */
  chance: number
  byLength: { from: number; chance: number }[]
}

const logit = (p: number) => Math.log(p / (1 - p))
const chanceOf = (x: number) => 1 / (1 + Math.exp(-x))
const clamp = (p: number, edge = 0.03) => Math.max(edge, Math.min(1 - edge, p))

/** Adds up five lanes. A lane counts its own matchup result, pulled toward the champions' general strength when games are few. */
export function compareTeams(allies: ChampPower[], enemies: ChampPower[], versus: (ally: ChampPower, enemy: ChampPower) => { wins: number; games: number } | null): TeamCompare {
  let total = 0
  const lanes: LaneMatchup[] = []
  for (const role of ROLES) {
    const a = allies.find((p) => p.role === role)
    const e = enemies.find((p) => p.role === role)
    const expected = (a ? logit(a.winRate) : 0) - (e ? logit(e.winRate) : 0)
    if (!a || !e) { total += expected; continue }
    const v = versus(a, e)
    total += v?.games ? logit(shrink(v.wins, v.games, chanceOf(expected), 250)) : expected
    lanes.push({ role, ally: a.championId, enemy: e.championId, winRate: v?.games ? v.wins / v.games : null, games: v?.games ?? 0 })
  }
  // At each length every champion moves the total by how much better or worse than usual it then does.
  const spans = [...new Set([...allies, ...enemies].flatMap((p) => p.curve.map((c) => c.from)))].sort((a, b) => a - b)
  const shift = (p: ChampPower, from: number) => { const c = p.curve.find((x) => x.from === from); return c ? logit(clamp(c.rate)) - logit(p.winRate) : 0 }
  const byLength = spans.map((from) => ({
    from, chance: chanceOf(total + allies.reduce((t, p) => t + shift(p, from), 0) - enemies.reduce((t, p) => t + shift(p, from), 0))
  }))
  return { allies, enemies, lanes, chance: chanceOf(total), byLength }
}

export interface Note { good: boolean; text: string }

/** What the two line-ups mean in plain words. */
export function teamNotes(t: TeamCompare, name: (id: number) => string): Note[] {
  const out: Note[] = []
  const full = t.allies.length === 5 && t.enemies.length === 5
  const early = t.byLength[0], late = t.byLength.at(-1)
  if (full && early && late && Math.abs(late.chance - early.chance) >= 0.04) {
    out.push(late.chance > early.chance
      ? { good: true, text: tr('С времето ставате по-силни. Не насилвай рано, дългата игра е ваша.', 'You get stronger with time. Don\'t force it early, a long game suits you.') }
      : { good: false, text: tr('Врагът става по-силен с времето. Играйте за ранни кули и дракони и затваряйте.', 'The enemy gets stronger with time. Play for early towers and dragons and close it out.') })
  }
  const known = t.lanes.filter((l) => l.winRate !== null && l.games >= 100)
  const best = [...known].sort((a, b) => b.winRate! - a.winRate!)[0]
  const worst = [...known].sort((a, b) => a.winRate! - b.winRate!)[0]
  if (best && best.winRate! >= 0.515) out.push({ good: true, text: tr(`Най-добър лейн: ${name(best.ally)} контрира ${name(best.enemy)}.`, `Best lane: ${name(best.ally)} counters ${name(best.enemy)}.`) })
  if (worst && worst.winRate! <= 0.485) out.push({ good: false, text: tr(`Най-труден лейн: ${name(worst.enemy)} контрира ${name(worst.ally)}. Пазете го.`, `Hardest lane: ${name(worst.enemy)} counters ${name(worst.ally)}. Look after it.`) })

  const share = (list: ChampPower[]) => {
    const k = list.filter((p) => p.damage && p.style)
    const sum = (f: (p: ChampPower) => number) => k.reduce((s, p) => s + f(p) * p.style!.damage, 0)
    return k.length === 5 ? sum((p) => (p.damage === 'ap' ? 1 : p.damage === 'mixed' ? 0.5 : 0)) / (sum(() => 1) || 1) : null
  }
  const enemyAp = share(t.enemies), allyAp = share(t.allies)
  if (enemyAp !== null && enemyAp <= 0.25) out.push({ good: true, text: tr('Щетите им са почти само физически: бронята е силна покупка.', 'Their damage is almost all physical: armor is a strong buy.') })
  if (enemyAp !== null && enemyAp >= 0.7) out.push({ good: true, text: tr('Щетите им са почти само магически: магическата защита е силна покупка.', 'Their damage is almost all magic: magic resist is a strong buy.') })
  if (allyAp !== null && (allyAp <= 0.2 || allyAp >= 0.75)) out.push({ good: false, text: allyAp <= 0.2 ? tr('Щетите ви са почти само физически. Врагът ще вдигне броня.', 'Your damage is almost all physical. The enemy will stack armor.') : tr('Щетите ви са почти само магически. Врагът ще вдигне магическа защита.', 'Your damage is almost all magic. The enemy will stack magic resist.') })

  const sum = (list: ChampPower[], k: 'durability' | 'cc') => (list.length === 5 && list.every((p) => p.style) ? list.reduce((s, p) => s + p.style![k], 0) : null)
  const tank = [sum(t.allies, 'durability'), sum(t.enemies, 'durability')], cc = [sum(t.allies, 'cc'), sum(t.enemies, 'cc')]
  if (tank[0] !== null && tank[1] !== null && Math.abs(tank[0] - tank[1]) >= 3) out.push(tank[0] > tank[1]
    ? { good: true, text: tr('Вие сте по-здрави. Дългите битки 5 на 5 са за вас.', 'You are tankier. Long 5v5 fights suit you.') }
    : { good: false, text: tr('Те са по-здрави. Избягвайте челни битки, хващайте ги един по един.', 'They are tankier. Avoid head-on fights, catch them one by one.') })
  if (cc[0] !== null && cc[1] !== null && Math.abs(cc[0] - cc[1]) >= 3) out.push(cc[0] > cc[1]
    ? { good: true, text: tr('Имате повече контрол (CC). Започвайте битките вие.', 'You have more crowd control. Be the ones who start fights.') }
    : { good: false, text: tr('Те имат повече контрол (CC). Помисли за Mercury\'s Treads и стой далеч от началото на битката.', 'They have more crowd control. Consider Mercury\'s Treads and stay out of the opening.') })
  return out
}

/* ---------- chance during and after the game ---------- */

/** How much 1000 gold moves the odds. Checked against real games: about 0.4 up to minute 20, then less, as everyone has more gold. */
const goldWeight = (minute: number) => 0.4 * Math.min(1, 20 / Math.max(minute, 1))
/** The draft matters less the longer the real game has been speaking. */
const draftWeight = (minute: number) => Math.max(0.2, 1 - minute / 40)

export const chanceFromGold = (goldDiff: number, minute: number, draft = 0.5) =>
  clamp(chanceOf(logit(clamp(draft)) * draftWeight(minute) + goldWeight(minute) * (goldDiff / 1000)))

/** Riot does not tell the enemy's gold, so it is estimated from items on one side and farm and kills on the other. */
export function estimateGold(g: LiveGame, prices: Record<number, number>): number {
  const side = (f: (p: LiveGame['players'][number]) => number) => g.players.reduce((t, p) => t + (p.ally ? f(p) : -f(p)), 0)
  const items = side((p) => p.items.reduce((t, id) => t + (prices[id] ?? 0), 0))
  const earned = side((p) => p.cs * 20 + p.kills * 330 + p.assists * 105)
  return Math.round((items + earned) / 2)
}

export function liveChance(g: LiveGame, prices: Record<number, number>, seconds: number, draft = 0.5): { chance: number; gold: number } {
  const gold = estimateGold(g, prices)
  const count = (kind: string, within = Infinity) => g.events.reduce((t, e) => t + (e.kind === kind && seconds - e.at <= within ? (e.ally ? 1 : -1) : 0), 0)
  const objectives = 0.12 * count('dragon') + 0.5 * Math.sign(count('baron', 180)) + 0.35 * Math.sign(count('inhibitor', 300))
  return { gold, chance: clamp(chanceOf(logit(chanceFromGold(gold, seconds / 60, draft)) + objectives)) }
}

export interface Story { curve: number[]; best: { minute: number; chance: number }; worst: { minute: number; chance: number }; turn: { from: number; to: number; change: number } | null }

/** Chance per minute of a finished game, seen from my team. */
export function matchStory(m: MatchAnalysis, draft = 0.5): Story | null {
  if (m.goldDiff.length < 6 || m.remake) return null
  const side = m.players.find((p) => p.pid === m.me)!.team === 100 ? 1 : -1
  const curve = m.goldDiff.map((g, i) => chanceFromGold(g * side, i, draft))
  const points = curve.map((chance, minute) => ({ chance, minute })).slice(3)
  const best = points.reduce((a, b) => (b.chance > a.chance ? b : a)), worst = points.reduce((a, b) => (b.chance < a.chance ? b : a))
  let turn: Story['turn'] = null
  for (let i = 3; i + 3 < curve.length; i++) {
    const change = curve[i + 3] - curve[i]
    if (Math.abs(change) >= 0.12 && Math.abs(change) > Math.abs(turn?.change ?? 0)) turn = { from: i, to: i + 3, change }
  }
  return { curve, best, worst, turn }
}

/* ---------- my own results against champions ---------- */
export interface VersusRecord { championId: number; games: number; wins: number; /** lanes won minus lost */ lane: number }

export function versusRecords(matches: MatchAnalysis[]): VersusRecord[] {
  const out = new Map<number, VersusRecord>()
  for (const m of matches) {
    if (m.remake || m.mapId !== 11) continue
    const me = m.players.find((p) => p.pid === m.me)!
    const foe = me.role ? m.players.find((p) => p.team !== me.team && p.role === me.role) : null
    if (!foe) continue
    const r = out.get(foe.championId) ?? { championId: foe.championId, games: 0, wins: 0, lane: 0 }
    const winner = m.lanes.find((l) => l.role === me.role)?.winner
    r.games++
    if (m.win) r.wins++
    if (winner) r.lane += winner === me.team ? 1 : -1
    out.set(foe.championId, r)
  }
  return [...out.values()].sort((a, b) => b.games - a.games)
}

/** Hardest and easiest opponents of a champion; small samples are pulled toward its usual result. */
export function splitCounters(rows: CounterRow[], usual: number, limit = 8): { hard: CounterRow[]; easy: CounterRow[] } {
  const value = (c: CounterRow) => shrink(c.wins, c.games, usual, 250)
  const list = rows.filter((c) => c.games >= 100).sort((a, b) => value(a) - value(b))
  return { hard: list.filter((c) => value(c) < usual).slice(0, limit), easy: list.filter((c) => value(c) > usual).reverse().slice(0, limit) }
}
