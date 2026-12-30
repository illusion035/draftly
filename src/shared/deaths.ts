import { tr, type Pair } from './i18n'
import type { Death, MatchAnalysis, MatchDeaths, Role } from './types'

/* Summoner's Rift in the client's units. */
const MIN = -120, WIDTH = 14990, HEIGHT = 15100
/** The enemy takes an objective this soon after a death: the death made room for it. */
const OBJECTIVE_SECONDS = 60
const MONSTERS: Record<string, Death['lost']> = { DRAGON: 'dragon', BARON_NASHOR: 'baron', RIFTHERALD: 'herald', HORDE: 'grubs', ATAKHAN: 'atakhan' }

/** Deaths of the player and of the role opponent. Positions are turned so that the own base is always bottom left and top lane stays top. */
export function findDeaths(m: Pick<MatchAnalysis, 'mapId' | 'me' | 'players'>, timeline: any): MatchDeaths | null {
  const events: any[] = (timeline?.frames ?? []).flatMap((f: any) => f.events ?? [])
  if (m.mapId !== 11 || !events.length) return null
  const team = new Map(m.players.map((p) => [p.pid, p.team]))
  const monsters = events.filter((e) => e.type === 'ELITE_MONSTER_KILL' && MONSTERS[e.monsterType])
  const of = (pid: number): Death[] => events.filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === pid && e.position).map((e) => {
    const u = (e.position.x - MIN) / WIDTH, v = (e.position.y - MIN) / HEIGHT
    const [x, y] = team.get(pid) === 200 ? [1 - v, 1 - u] : [u, v]
    const after = monsters.find((o) => o.timestamp >= e.timestamp && o.timestamp - e.timestamp <= OBJECTIVE_SECONDS * 1000 && team.has(o.killerId) && team.get(o.killerId) !== team.get(pid))
    return {
      at: Math.round(e.timestamp / 1000), x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000,
      by: [e.killerId, ...(e.assistingParticipantIds ?? [])].filter((id: number) => team.has(id) && team.get(id) !== team.get(pid)),
      lost: after ? MONSTERS[after.monsterType] : null
    }
  })
  const me = m.players.find((p) => p.pid === m.me)!
  const rival = me.role ? m.players.find((p) => p.role === me.role && p.team !== me.team) : undefined
  return { me: of(m.me), rival: rival ? of(rival.pid) : null }
}

/* ---------- places ---------- */
export type Zone = 'ownBase' | 'enemyBase' | 'top' | 'mid' | 'bot' | 'river' | 'ownJungle' | 'enemyJungle'
export const ZONE_NAME: Record<Zone, Pair> = {
  ownBase: ['в твоята база', 'in your base'], enemyBase: ['в тяхната база', 'in their base'], top: ['на горния лейн', 'in top lane'], mid: ['на средния лейн', 'in mid lane'], bot: ['на долния лейн', 'in bot lane'],
  river: ['в реката', 'in the river'], ownJungle: ['в твоята джунгла', 'in your jungle'], enemyJungle: ['в тяхната джунгла', 'in their jungle']
}
type Spot = Pick<Death, 'x' | 'y'>
/** Past the river, on the enemy half. */
export const forward = (d: Spot) => d.x + d.y > 1
export function zoneOf({ x, y }: Spot): Zone {
  if (Math.hypot(x, y) < 0.31) return 'ownBase'
  if (Math.hypot(1 - x, 1 - y) < 0.31) return 'enemyBase'
  if (x < 0.135 || y > 0.865 || (x < 0.2 && y > 0.8)) return 'top'
  if (y < 0.135 || x > 0.865 || (y < 0.2 && x > 0.8)) return 'bot'
  if (Math.abs(x - y) < 0.075) return 'mid'
  if (Math.abs(x + y - 1) < 0.1) return 'river'
  return x + y > 1 ? 'enemyJungle' : 'ownJungle'
}
const LANE: Record<Role, Zone | null> = { top: 'top', mid: 'mid', adc: 'bot', support: 'bot', jungle: null }

/* ---------- time ---------- */
export type Phase = 'all' | 'lane' | 'mid' | 'late'
export const inPhase = (d: Death, p: Phase) => p === 'all' || (p === 'lane' ? d.at < 14 * 60 : p === 'mid' ? d.at >= 14 * 60 && d.at < 25 * 60 : d.at >= 25 * 60)

/* ---------- repeated mistakes ---------- */
export interface Case { d: Death; m: MatchAnalysis; prev: Death | null }
export type MistakeId = 'objective' | 'gank' | 'side' | 'jungle' | 'caught' | 'duel' | 'again'
export interface Mistake { id: MistakeId; count: number; perGame: number; rivalPerGame: number }
export const MISTAKE_TEXT: Record<MistakeId, { title: Pair; tip: Pair }> = {
  objective: { title: ['Умираш точно преди обект', 'You die right before an objective'], tip: ['До минута след смъртта ти врагът взима дракон, Барон или друг обект. Върни се в базата 90 секунди по-рано и чакай с отбора.', 'Within a minute of your death the enemy takes a dragon, Baron or another objective. Recall 90 seconds earlier and wait with your team.'] },
  gank: { title: ['Умираш от gank на лейна', 'You die to ganks in lane'], tip: ['До 14-ата минута вражеският джънглър участва в смъртта. Сложи ward в реката към 2:45 и отстъпи, щом не го виждаш.', 'Before 14 minutes the enemy jungler takes part in the kill. Ward the river around 2:45 and step back when you cannot see them.'] },
  side: { title: ['Избързваш по страничен лейн', 'You push too far in a side lane'], tip: ['След 20-ата минута умираш отвъд реката горе или долу. Бутни вълната до реката и се върни, ако не виждаш поне трима врагове.', 'After 20 minutes you die past the river, top or bottom. Push the wave to the river and leave unless you can see three enemies.'] },
  jungle: { title: ['Умираш в тяхната джунгла', 'You die in their jungle'], tip: ['Влизай там само с човек до теб или когато знаеш къде са враговете.', 'Go in only with someone next to you or when you know where the enemies are.'] },
  caught: { title: ['Убиват те трима или повече', 'Three or more kill you'], tip: ['Стой зад фронтлайна и не проверявай храст пръв. Ако отборът ти е далеч, отстъпи.', 'Stay behind your front line and never check a bush first. If your team is far, back off.'] },
  duel: { title: ['Губиш дуели един на един', 'You lose one-on-one fights'], tip: ['Преди да влезеш, сравни нивото, предметите и дали имаш Flash. Ако две от трите са за тях, откажи се.', 'Before you go in, compare levels, items and Flash. If two of the three favour them, do not fight.'] },
  again: { title: ['Умираш пак веднага след това', 'You die again straight away'], tip: ['Втора смърт до две минути след предишната. След смърт събери една безопасна вълна, преди да се биеш.', 'A second death within two minutes. After dying, collect one safe wave before you fight.'] }
}

export function isMistake(id: MistakeId, { d, m, prev }: Case, role: Role | null): boolean {
  const zone = zoneOf(d)
  switch (id) {
    case 'objective': return d.lost !== null
    case 'gank': return d.at < 14 * 60 && !!role && zone === LANE[role] && d.by.some((pid) => m.players.find((p) => p.pid === pid)?.role === 'jungle')
    case 'side': return d.at >= 20 * 60 && (zone === 'top' || zone === 'bot') && forward(d)
    case 'jungle': return zone === 'enemyJungle'
    case 'caught': return d.by.length >= 3
    case 'duel': return d.by.length === 1
    case 'again': return !!prev && d.at - prev.at <= 120
  }
}

const cases = (m: MatchAnalysis, list: Death[]): Case[] => list.map((d, i) => ({ d, m, prev: list[i - 1] ?? null }))
export const BUCKET = 5, BUCKETS = 8

export interface DeathReport {
  games: number
  cases: Case[]
  perGame: number
  rivalPerGame: number
  zones: { zone: Zone; count: number }[]
  /** deaths per five minutes played, for 0-5, 5-10, … and 35+ */
  curve: { me: number; rival: number }[]
  /** what happens more often than to the role opponents, worst first */
  mistakes: Mistake[]
}

/** Compares with the role opponents of the same games, so what is normal for a role is not called a mistake. */
export function deathReport(all: MatchAnalysis[]): DeathReport | null {
  const list = all.filter((m) => !m.remake && m.deaths?.rival)
  const n = list.length
  if (!n) return null
  const roleOf = (m: MatchAnalysis) => m.players.find((p) => p.pid === m.me)!.role
  const mine = list.flatMap((m) => cases(m, m.deaths!.me)), theirs = list.flatMap((m) => cases(m, m.deaths!.rival!))
  const zones = new Map<Zone, number>()
  for (const c of mine) zones.set(zoneOf(c.d), (zones.get(zoneOf(c.d)) ?? 0) + 1)
  const bucket = (d: Death) => Math.min(BUCKETS - 1, Math.floor(d.at / 60 / BUCKET))
  const curve = Array.from({ length: BUCKETS }, (_, i) => {
    const played = list.reduce((t, m) => t + Math.max(0, Math.min(i === BUCKETS - 1 ? Infinity : BUCKET, m.duration / 60 - i * BUCKET)), 0)
    const rate = (cs: Case[]) => (played >= BUCKET ? (cs.filter((c) => bucket(c.d) === i).length / played) * BUCKET : 0)
    return { me: rate(mine), rival: rate(theirs) }
  })
  const mistakes = (Object.keys(MISTAKE_TEXT) as MistakeId[]).map((id): Mistake => {
    const count = (cs: Case[]) => cs.filter((c) => isMistake(id, c, roleOf(c.m))).length
    return { id, count: count(mine), perGame: count(mine) / n, rivalPerGame: count(theirs) / n }
  }).filter((x) => x.count >= Math.max(3, n * 0.2) && x.perGame > x.rivalPerGame * 1.1).sort((a, b) => (b.perGame - b.rivalPerGame) - (a.perGame - a.rivalPerGame))
  return {
    games: n, cases: mine, perGame: mine.length / n, rivalPerGame: theirs.length / n, curve, mistakes,
    zones: [...zones].map(([zone, count]) => ({ zone, count })).sort((a, b) => b.count - a.count)
  }
}
