import { tr } from './i18n'
import { shrink } from './draft-logic'
import { absoluteLp, lpName } from './session'
import type { LiveGame, LpPoint, MatchAnalysis, RankInfo, Role } from './types'
import type { TeamCompare } from './team'

const me = (m: MatchAnalysis) => m.players.find((p) => p.pid === m.me)!
const rival = (m: MatchAnalysis, p = me(m)) => (p.role ? m.players.find((o) => o.role === p.role && o.team !== p.team) : undefined)
const played = (all: MatchAnalysis[]) => all.filter((m) => !m.remake && m.mapId === 11)
const APEX = ['MASTER', 'GRANDMASTER', 'CHALLENGER']

/* ---------- the way to the next division ---------- */
export interface Forecast {
  /** average LP for a win and for a loss, as positive numbers */
  gain: number
  loss: number
  /** share of games that must be won to stand still */
  breakEven: number
  winRate: number
  games: number
  next: string
  /** straight wins to the next division */
  winsToNext: number
  tier: string
  /** games to the next tier at the present win rate; null when it does not lead up */
  gamesToTier: number | null
}

/** Typical LP steps. The client sometimes reports an old value for a few seconds, so only the last one of each five minutes counts. */
export function lpSteps(points: LpPoint[]): { gain: number; loss: number } {
  const settled = points.filter((p, i) => !points[i + 1] || points[i + 1].at - p.at > 300_000).map(absoluteLp)
  const steps = settled.slice(1).map((v, i) => v - settled[i]).filter((d) => d && Math.abs(d) <= 40).slice(-20)
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 20)
  return { gain: avg(steps.filter((d) => d > 0)), loss: avg(steps.filter((d) => d < 0).map((d) => -d)) }
}

export function forecast(rank: RankInfo | null, points: LpPoint[], all: MatchAnalysis[]): Forecast | null {
  if (!rank || APEX.includes(rank.tier)) return null
  const steps = lpSteps(points)
  const { gain, loss } = steps
  const solo = all.filter((m) => m.queueId === 420 && !m.remake).slice(0, 40)
  // Few games say little, so the rate is pulled toward the season and an even score.
  const season = rank.wins + rank.losses >= 20 && rank.losses > 0 ? shrink(rank.wins, rank.wins + rank.losses, 0.5, 20) : 0.5
  const winRate = shrink(solo.filter((m) => m.win).length, solo.length, season, 20)
  const now = absoluteLp(rank)
  const division = (Math.floor(now / 100) + 1) * 100, tier = (Math.floor(now / 400) + 1) * 400
  const perGame = winRate * gain - (1 - winRate) * loss
  const games = (tier - now) / perGame
  return {
    gain, loss, breakEven: loss / (gain + loss), winRate, games: solo.length,
    next: lpName(division), winsToNext: Math.max(1, Math.ceil((division - now) / gain)), tier: lpName(tier).split(' ')[0],
    gamesToTier: perGame > 0.3 && games <= 400 ? Math.ceil(games) : null
  }
}

/* ---------- when do I win ---------- */
export interface Habit { id: string; /** better or worse with it */ good: boolean; text: string; tip: string; with: { games: number; wins: number }; without: { games: number; wins: number } }

const SESSION_GAP = 3 * 3600_000
/** Place of each game in its session and the result of the one before. */
function inSession(list: MatchAnalysis[]): Map<MatchAnalysis, { n: number; before: boolean | null }> {
  const out = new Map<MatchAnalysis, { n: number; before: boolean | null }>()
  let last: MatchAnalysis | null = null
  for (const m of [...list].sort((a, b) => a.createdAt - b.createdAt)) {
    const same = last !== null && m.createdAt - (last.createdAt + last.duration * 1000) < SESSION_GAP
    out.set(m, { n: same ? out.get(last!)!.n + 1 : 1, before: same ? last!.win : null })
    last = m
  }
  return out
}

/** Situations in which the results clearly differ. Only what the player can decide about, and always with the real counts. */
export function habits(all: MatchAnalysis[], names: { role: Record<Role, string> }): Habit[] {
  const list = played(all)
  const spot = inSession(list)
  const roles = new Map<Role, number>()
  for (const m of list) { const r = me(m).role; if (r) roles.set(r, (roles.get(r) ?? 0) + 1) }
  const main = [...roles].sort((a, b) => b[1] - a[1])[0]?.[0]
  const deaths = list.map((m) => me(m).deaths).sort((a, b) => a - b)
  const cap = Math.max(3, deaths[Math.floor(deaths.length * 0.4)] ?? 5)
  const defs: { id: string; ask: (m: MatchAnalysis) => boolean | null; text: string; up: string; down: string }[] = [
    { id: 'tilt', ask: (m) => (spot.get(m)!.before === null ? null : !spot.get(m)!.before), text: tr('Веднага след загуба', 'Right after a loss'), up: tr('Загубата не те разклаща. Продължавай спокойно.', 'A loss does not shake you. Carry on calmly.'), down: tr('След загуба стани, пий вода и чак тогава търси пак.', 'After a loss get up, drink some water, then queue again.') },
    { id: 'long', ask: (m) => spot.get(m)!.n >= 4, text: tr('От 4-тия мач в сесия нататък', 'From the 4th game of a session on'), up: tr('Загряваш бавно. Планирай по-дълги сесии.', 'You warm up slowly. Plan longer sessions.'), down: tr('Спирай след третия мач. Свежата глава носи LP.', 'Stop after the third game. A fresh mind brings LP.') },
    { id: 'night', ask: (m) => { const h = new Date(m.createdAt).getHours(); return h >= 22 || h < 5 }, text: tr('Късно вечер, след 22 ч.', 'Late at night, after 22:00'), up: tr('Вечер играеш добре. Това е твоето време.', 'You play well at night. This is your time.'), down: tr('Остави ranked за по-рано през деня.', 'Keep ranked for earlier in the day.') },
    { id: 'main', ask: (m) => (main ? me(m).role === main : null), text: tr(`Когато си ${main ? names.role[main] : ''}`, `When you play ${main ? names.role[main] : ''}`), up: tr('Търси с тази роля първа, тя те качва.', 'Queue with this role first, it takes you up.'), down: tr('Играеш я най-много, но другаде печелиш повече. Опитай друга основна роля.', 'You play it most but win more elsewhere. Try another main role.') },
    { id: 'deaths', ask: (m) => me(m).deaths <= cap, text: tr(`С най-много ${cap} смърти`, `With at most ${cap} deaths`), up: tr('Оставането живо ти печели мачове. Пази го като правило.', 'Staying alive wins you games. Keep it as a rule.'), down: tr('Играеш твърде предпазливо. Влизай, когато отборът влиза.', 'You play too safely. Go in when your team goes in.') },
    { id: 'kp', ask: (m) => me(m).kp >= 0.5, text: tr('С участие в поне половината убийства', 'With a part in at least half of the kills'), up: tr('Мачовете ти се печелят с отбора. Тръгвай към битките навреме.', 'Your games are won with the team. Head to fights in time.'), down: tr('Повече битки не ти носят победи. Взимай кули, докато другите се бият.', 'More fights do not bring you wins. Take towers while others fight.') },
    { id: 'lane', ask: (m) => { const l = m.lanes.find((x) => x.role === me(m).role); return l?.winner ? l.winner === me(m).team : null }, text: tr('След спечелен лейн', 'After winning lane'), up: tr('Лейнът ти решава мачове. Избирай герои, с които го печелиш.', 'Your lane decides games. Pick champions that win it for you.'), down: tr('Печелиш лейна, но не и мача. С преднина тръгни към дракон или друг лейн.', 'You win lane but not the game. With a lead move to the dragon or another lane.') },
    { id: 'pinks', ask: (m) => me(m).controlWards >= 2, text: tr('С поне 2 Control Ward-а', 'With at least 2 Control Wards'), up: tr('75 злато за повече победи. Купувай ги винаги.', '75 gold for more wins. Always buy them.'), down: '' }
  ]
  const count = (xs: MatchAnalysis[]) => ({ games: xs.length, wins: xs.filter((m) => m.win).length })
  return defs.flatMap((d): (Habit & { weight: number })[] => {
    const a = count(list.filter((m) => d.ask(m) === true)), b = count(list.filter((m) => d.ask(m) === false))
    if (a.games < 6 || b.games < 6) return []
    const diff = a.wins / a.games - b.wins / b.games
    const good = diff > 0
    if (Math.abs(diff) < 0.12 || (!good && !d.down)) return []
    return [{ id: d.id, good, text: d.text, tip: good ? d.up : d.down, with: a, without: b, weight: Math.abs(diff) * Math.sqrt(Math.min(a.games, b.games)) }]
  }).sort((a, b) => b.weight - a.weight).slice(0, 5).map(({ weight: _, ...h }) => h)
}

/** Many roles in few games slow the climb down; null when the player is focused. */
export function roleSpread(all: MatchAnalysis[]): { roles: { role: Role; games: number; wins: number }[]; games: number } | null {
  const list = played(all).filter((m) => m.queueId === 420).slice(0, 40)
  const by = new Map<Role, { games: number; wins: number }>()
  for (const m of list) { const r = me(m).role; if (r) { const x = by.get(r) ?? { games: 0, wins: 0 }; x.games++; if (m.win) x.wins++; by.set(r, x) } }
  const roles = [...by].map(([role, x]) => ({ role, ...x })).sort((a, b) => b.games - a.games)
  const top = roles.slice(0, 2).reduce((t, r) => t + r.games, 0)
  return list.length >= 15 && top / list.length < 0.7 ? { roles, games: list.length } : null
}

/* ---------- which champions ---------- */
export type Verdict = 'climb' | 'keep' | 'drop' | 'few'
export interface PoolLine { championId: number; role: Role | null; games: number; wins: number; kda: number; csPerMin: number; score: number; lane: number; verdict: Verdict }

export function championPool(all: MatchAnalysis[]): PoolLine[] {
  const by = new Map<number, MatchAnalysis[]>()
  for (const m of played(all)) by.set(me(m).championId, [...(by.get(me(m).championId) ?? []), m])
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
  return [...by].map(([championId, ms]): PoolLine & { rate: number } => {
    const ps = ms.map(me), wins = ms.filter((m) => m.win).length, score = mean(ps.map((p) => p.score))
    const roles = new Map<Role, number>()
    for (const p of ps) if (p.role) roles.set(p.role, (roles.get(p.role) ?? 0) + 1)
    const lane = ms.reduce((t, m) => { const l = m.lanes.find((x) => x.role === me(m).role); return t + (l?.winner ? (l.winner === me(m).team ? 1 : -1) : 0) }, 0)
    // The own score counts a little too: it shows form that a few results hide.
    const rate = shrink(wins, ms.length, 0.5, 4) + (score - 5) * 0.015
    return {
      championId, role: [...roles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, games: ms.length, wins, score, lane, rate,
      kda: mean(ps.map((p) => p.kills + p.assists)) / Math.max(1, mean(ps.map((p) => p.deaths))),
      csPerMin: mean(ms.map((m) => me(m).cs / (m.duration / 60))),
      verdict: ms.length < 3 ? 'few' : rate >= 0.54 && ms.length >= 5 ? 'climb' : rate <= 0.44 ? 'drop' : 'keep'
    }
  }).sort((a, b) => Number(a.verdict === 'few') - Number(b.verdict === 'few') || b.rate - a.rate || b.games - a.games).map(({ rate: _, ...p }) => p)
}

export interface Threat { championId: number; role: Role | null; games: number; wins: number; lane: number; laneGames: number }
/** Enemy champions the player loses to most, whatever lane they were in. */
export function threats(all: MatchAnalysis[]): Threat[] {
  const by = new Map<number, Threat & { roles: Map<Role, number> }>()
  for (const m of played(all)) {
    const p = me(m), r = rival(m)
    for (const e of m.players) {
      if (e.team === p.team) continue
      const t = by.get(e.championId) ?? { championId: e.championId, role: null, games: 0, wins: 0, lane: 0, laneGames: 0, roles: new Map() }
      t.games++
      if (m.win) t.wins++
      if (e.role) t.roles.set(e.role, (t.roles.get(e.role) ?? 0) + 1)
      if (e === r) {
        const l = m.lanes.find((x) => x.role === p.role)
        t.laneGames++
        if (l?.winner) t.lane += l.winner === p.team ? 1 : -1
      }
      by.set(e.championId, t)
    }
  }
  const danger = (t: Threat) => 1 - shrink(t.wins, t.games, 0.5, 4) - t.lane * 0.04
  return [...by.values()].filter((t) => t.games >= 3 && danger(t) >= 0.55).sort((a, b) => danger(b) - danger(a) || b.games - a.games)
    .map(({ roles, ...t }) => ({ ...t, role: [...roles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }))
}

/* ---------- people ---------- */
export interface Met { puuid: string; name: string; tag: string; championId: number; ally: boolean; with: { games: number; wins: number }; against: { games: number; wins: number }; at: number }
/** Everyone from the known games, latest first. */
export function peopleMet(all: MatchAnalysis[]): Met[] {
  const by = new Map<string, Met>()
  for (const m of [...all].filter((x) => !x.remake).sort((a, b) => b.createdAt - a.createdAt)) {
    const team = me(m).team
    for (const p of m.players) {
      if (p.pid === m.me || p.puuid.length < 20 || !p.name) continue
      const x = by.get(p.puuid) ?? { puuid: p.puuid, name: p.name, tag: p.tag, championId: p.championId, ally: p.team === team, with: { games: 0, wins: 0 }, against: { games: 0, wins: 0 }, at: m.createdAt }
      const side = p.team === team ? x.with : x.against
      side.games++
      if (m.win) side.wins++
      by.set(p.puuid, x)
    }
  }
  return [...by.values()]
}

/* ---------- plan for one game ---------- */
export interface LanePlan { tone: 'hard' | 'even' | 'good'; text: string }
export function lanePlan(t: Pick<TeamCompare, 'lanes'> | null, mine: number, role: Role | null, name: (id: number) => string): LanePlan | null {
  const l = t?.lanes.find((x) => x.ally === mine && x.role === role)
  if (!l || l.winRate === null) return null
  const foe = name(l.enemy)
  if (role === 'jungle') return l.winRate >= 0.515
    ? { tone: 'good', text: tr(`Силен си срещу ${foe}. Влизай в неговата гора, когато лейновете ти са напред.`, `You are strong against ${foe}. Invade when your lanes have priority.`) }
    : l.winRate <= 0.485 ? { tone: 'hard', text: tr(`${foe} е по-силен 1 на 1. Не го срещай сам, играй от другата страна на картата.`, `${foe} wins the 1v1. Don't meet them alone, play the opposite side of the map.`) }
      : { tone: 'even', text: tr(`Равно срещу ${foe}. Решава кой пръв ще стигне до обекта.`, `Even against ${foe}. It comes down to who reaches the objective first.`) }
  if (l.winRate >= 0.515) return { tone: 'good', text: tr(`Имаш предимство срещу ${foe}. Натискай вълната и търси размени рано.`, `You have the edge on ${foe}. Push the wave and look for trades early.`) }
  if (l.winRate <= 0.485) return { tone: 'hard', text: tr(`${foe} е труден за теб. Дръж вълната до кулата си и вземай само сигурния фарм.`, `${foe} is hard for you. Keep the wave near your tower and take only safe farm.`) }
  return { tone: 'even', text: tr(`Равен лейн срещу ${foe}. Чакай негова грешка, преди да влезеш.`, `Even lane against ${foe}. Wait for their mistake before you go in.`) }
}

/** How the goal stands right now; null when the live game does not show the number. */
export function liveGoal(goal: { id: string; target?: number }, g: LiveGame, seconds: number): { ok: boolean; text: string } | null {
  const p = g.players.find((x) => x.isMe)
  if (!p) return null
  const one = (x: number) => (Math.round(x * 10) / 10).toFixed(1).replace('.', tr(',', '.'))
  const team = g.players.filter((x) => x.ally).reduce((t, x) => t + x.kills, 0)
  if (goal.id === 'deaths' && goal.target) return { ok: p.deaths <= goal.target, text: tr(`Сега: ${p.deaths} от ${goal.target}`, `Now: ${p.deaths} of ${goal.target}`) }
  if (goal.id === 'early' && seconds < 14 * 60) return { ok: p.deaths <= 1, text: tr(`Сега: ${p.deaths}`, `Now: ${p.deaths}`) }
  if (goal.id === 'cs' && goal.target && seconds > 180) { const v = p.cs / (seconds / 60); return { ok: v >= goal.target, text: tr(`Сега: ${one(v)} на минута`, `Now: ${one(v)} per minute`) } }
  if (goal.id === 'kp' && team >= 3) { const v = (p.kills + p.assists) / team; return { ok: v >= 0.5, text: tr(`Сега: ${Math.round(v * 100)}%`, `Now: ${Math.round(v * 100)}%`) } }
  return null
}

