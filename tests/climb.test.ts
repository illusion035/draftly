import { beforeEach, expect, test } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BookStore } from '../src/main/book'
import { championPool, forecast, habits, lanePlan, liveGoal, lpSteps, peopleMet, roleSpread, threats } from '../src/shared/climb'
import { setLang } from '../src/shared/i18n'
import type { LiveGame, MatchAnalysis, Player, RankInfo, Role } from '../src/shared/types'

beforeEach(() => setLang('bg'))
const HOUR = 3600_000, T = new Date(2026, 11, 1, 12).getTime()
const ROLE = { top: 'Top', jungle: 'Jungle', mid: 'Mid', adc: 'ADC', support: 'Support' }
const rank = (o: Partial<RankInfo> = {}): RankInfo => ({ queue: '', tier: 'PLATINUM', division: 'III', lp: 91, wins: 60, losses: 55, ...o })

function match(i: number, win: boolean, o: { at?: number; me?: Partial<Player>; foe?: number; role?: Role; lane?: 'won' | 'lost' } = {}): MatchAnalysis {
  const p = (pid: number, team: 100 | 200, x: Partial<Player> = {}) => ({ pid, team, puuid: `player-${pid}`.padEnd(40, 'x'), name: `N${pid}`, tag: 'EUNE', championId: pid, role: pid % 5 === 1 ? o.role ?? 'mid' : null, deaths: 5, kills: 5, assists: 5, cs: 180, kp: 0.4, score: 5, controlWards: 0, ...x }) as Player
  return {
    gameId: i, queueId: 420, mapId: 11, createdAt: o.at ?? T + i * 24 * HOUR, duration: 1800, remake: false, win, me: 1, goldDiff: [],
    players: [p(1, 100, { championId: 103, ...o.me }), p(2, 100), p(6, 200, { championId: o.foe ?? 238 })],
    lanes: o.lane ? [{ role: o.role ?? 'mid', blue: 1, red: 6, minute: 14, goldDiff: 0, xpDiff: 0, csDiff: 0, points: 0, level: 1, winner: o.lane === 'won' ? 100 : 200 }] : []
  }
}

test('LP steps skip the stale value the client shows for a few seconds', () => {
  const at = (min: number, lp: number) => ({ at: T + min * 60_000, tier: 'PLATINUM', division: 'II', lp })
  // Real case: 57, then 36 for nine seconds, then 57 again, then 35.
  expect(lpSteps([at(0, 37), at(40, 57), at(80, 36), at(80.15, 57), at(120, 35)])).toEqual({ gain: 20, loss: 22 })
  expect(lpSteps([])).toEqual({ gain: 20, loss: 20 })
})

test('forecast: next division, next tier, and no promise when the win rate is too low', () => {
  const good = forecast(rank(), [], Array.from({ length: 40 }, (_, i) => match(i, i % 10 < 7)))!
  expect(good).toMatchObject({ next: 'Platinum II', winsToNext: 1, tier: 'Emerald' })
  expect(good.gamesToTier).toBeGreaterThan(10)
  const bad = forecast(rank(), [], Array.from({ length: 40 }, (_, i) => match(i, i % 10 < 3)))!
  expect(bad.gamesToTier).toBeNull()
  expect(bad.breakEven).toBeCloseTo(0.5)
  expect(forecast(rank({ tier: 'MASTER' }), [], [])).toBeNull()
  expect(forecast(null, [], [])).toBeNull()
  // Winning exactly to the border still needs one more win, never zero.
  expect(forecast(rank({ lp: 0 }), [], [])!.winsToNext).toBe(5)
})

test('habits compare real groups and stay silent when there is too little', () => {
  // Three games a day: win, loss, loss after the loss.
  const list = Array.from({ length: 8 }, (_, d) => [match(d * 3, true, { at: T + d * 24 * HOUR }), match(d * 3 + 1, false, { at: T + d * 24 * HOUR + HOUR }), match(d * 3 + 2, false, { at: T + d * 24 * HOUR + 2 * HOUR })]).flat()
  list.forEach((m, i) => { if (i % 6 === 1) m.win = true })
  const tilt = habits(list, { role: ROLE }).find((h) => h.id === 'tilt')
  // After a loss: never won; after a win: half.
  expect(tilt).toBeUndefined()
  list.forEach((m, i) => { m.win = i % 6 !== 1 && i % 6 !== 2 })
  const h = habits(list, { role: ROLE })
  expect(h.every((x) => x.with.games >= 6 && x.without.games >= 6)).toBe(true)
  expect(habits(list.slice(0, 5), { role: ROLE })).toEqual([])
})

test('role spread speaks up only when the games are scattered', () => {
  const roles: Role[] = ['top', 'jungle', 'mid', 'adc', 'support']
  expect(roleSpread(Array.from({ length: 20 }, (_, i) => match(i, true, { role: roles[i % 5] })))!.roles).toHaveLength(5)
  expect(roleSpread(Array.from({ length: 20 }, (_, i) => match(i, true, { role: i % 6 ? 'mid' : 'top' })))).toBeNull()
})

test('champion pool: what to climb with, what to drop, what is unknown', () => {
  const list = [
    ...Array.from({ length: 8 }, (_, i) => match(i, i < 6, { me: { championId: 1, score: 6 } })),
    ...Array.from({ length: 6 }, (_, i) => match(20 + i, i < 1, { me: { championId: 2, score: 4 } })),
    match(40, true, { me: { championId: 3 } })
  ]
  expect(championPool(list).map((c) => [c.championId, c.verdict])).toEqual([[1, 'climb'], [2, 'drop'], [3, 'few']])
})

test('threats: only champions met three times and lost to', () => {
  const list = [...[0, 1, 2, 3].map((i) => match(i, false, { foe: 238, lane: 'lost' })), ...[4, 5, 6, 7].map((i) => match(i, true, { foe: 84 })), match(8, false, { foe: 55 })]
  expect(threats(list)).toEqual([{ championId: 238, role: 'mid', games: 4, wins: 0, lane: -4, laneGames: 4 }])
})

test('people met keep wins together and against apart', () => {
  const met = peopleMet([match(1, true), match(2, false)])
  expect(met.find((p) => p.name === 'N2')).toMatchObject({ ally: true, with: { games: 2, wins: 1 }, against: { games: 0 } })
  expect(met.find((p) => p.name === 'N6')).toMatchObject({ ally: false, against: { games: 2, wins: 1 } })
})

test('lane plan follows the matchup and says nothing without data', () => {
  const t = (winRate: number | null) => ({ lanes: [{ role: 'mid' as Role, ally: 103, enemy: 238, winRate, games: 900 }] })
  expect(lanePlan(t(0.46), 103, 'mid', () => 'Zed')).toMatchObject({ tone: 'hard' })
  expect(lanePlan(t(0.54), 103, 'mid', () => 'Zed')).toMatchObject({ tone: 'good' })
  expect(lanePlan(t(null), 103, 'mid', () => 'Zed')).toBeNull()
})

test('live goal reads the scoreboard', () => {
  const g = { startedAt: 0, events: [], players: [{ isMe: true, ally: true, kills: 3, deaths: 6, assists: 1, cs: 70 }, { isMe: false, ally: true, kills: 5 }] } as unknown as LiveGame
  expect(liveGoal({ id: 'deaths', target: 5 }, g, 600)).toEqual({ ok: false, text: 'Сега: 6 от 5' })
  expect(liveGoal({ id: 'cs', target: 6.5 }, g, 600)).toEqual({ ok: true, text: 'Сега: 7,0 на минута' })
  expect(liveGoal({ id: 'kp' }, g, 600)!.ok).toBe(true)
  expect(liveGoal({ id: 'pinks' }, g, 600)).toBeNull()
})

test('the book survives a restart, keeps pinned players and clears empty notes', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'draftly-')), 'book.json')
  const b = new BookStore(file)
  b.visited({ puuid: 'a', name: 'A', tag: 'X', iconId: 1 }, 1)
  b.pin('a', true)
  for (let i = 0; i < 40; i++) b.visited({ puuid: `p${i}`, name: 'P', tag: 'X', iconId: 1 }, i + 2)
  b.note(238, '  пази се от W  ')
  b.note(103, 'x'); b.note(103, ' ')
  const again = new BookStore(file).value
  expect(again.players).toHaveLength(25)
  expect(again.players.find((p) => p.puuid === 'a')?.pinned).toBe(true)
  expect(again.notes).toEqual({ 238: 'пази се от W' })
})
