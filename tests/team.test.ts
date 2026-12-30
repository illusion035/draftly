import { expect, test } from 'vitest'
import { chanceFromGold, compareTeams, estimateGold, liveChance, matchStory, splitCounters, teamNotes, type ChampPower } from '../src/shared/team'
import { ROLES } from '../src/shared/types'

const champ = (championId: number, i: number, o: Partial<ChampPower> = {}): ChampPower => ({
  championId, role: ROLES[i], winRate: 0.5, curve: [{ from: 0, rate: 0.5 }, { from: 40, rate: 0.5 }], damage: 'ad', style: { damage: 2, durability: 1, cc: 1, mobility: 1 }, ...o
})
const five = (from: number, o: Partial<ChampPower> = {}) => ROLES.map((_, i) => champ(from + i, i, o))

test('equal line-ups are 50%, and the comparison is symmetric', () => {
  expect(compareTeams(five(1), five(11), () => null).chance).toBeCloseTo(0.5)
  const v = (a: ChampPower, e: ChampPower) => (a.championId === 1 ? { wins: 5600, games: 10000 } : e.championId === 1 ? { wins: 4400, games: 10000 } : null)
  const one = compareTeams(five(1), five(11), v), two = compareTeams(five(11), five(1), v)
  expect(one.chance).toBeGreaterThan(0.55)
  expect(one.chance + two.chance).toBeCloseTo(1)
})

test('a few lucky games do not make a counter', () => {
  const t = compareTeams([champ(1, 0)], [champ(2, 0)], () => ({ wins: 5, games: 5 }))
  expect(t.chance).toBeLessThan(0.52)
})

test('names late scaling and one-sided damage', () => {
  const late = five(1, { curve: [{ from: 0, rate: 0.48 }, { from: 40, rate: 0.53 }] })
  const t = compareTeams(late, five(11, { damage: 'ap' }), () => null)
  expect(t.byLength.at(-1)!.chance).toBeGreaterThan(t.byLength[0].chance)
  const notes = teamNotes(t, String).map((n) => n.text).join(' ')
  expect(notes).toMatch(/дългата игра/)
  expect(notes).toMatch(/магическата защита/)
})

test('gold moves the odds, less so late in the game', () => {
  expect(chanceFromGold(0, 10)).toBeCloseTo(0.5)
  expect(chanceFromGold(5000, 20)).toBeGreaterThan(chanceFromGold(5000, 40))
  expect(chanceFromGold(3000, 15) + chanceFromGold(-3000, 15)).toBeCloseTo(1)
  expect(chanceFromGold(90000, 20)).toBeLessThanOrEqual(0.97)
})

test('live odds come from items, farm, kills and objectives', () => {
  const p = (ally: boolean, o = {}) => ({ puuid: '', championId: 1, ally, isMe: false, role: null, level: 1, kills: 0, deaths: 0, assists: 0, cs: 100, items: [], respawnAt: null, ...o })
  const g: any = { startedAt: 0, players: [p(true), p(false)], events: [] }
  expect(liveChance(g, {}, 900).chance).toBeCloseTo(0.5)
  g.players[0] = p(true, { items: [3031], kills: 3 })
  expect(estimateGold(g, { 3031: 3400 })).toBe(2195)
  const ahead = liveChance(g, { 3031: 3400 }, 900).chance
  g.events = [{ at: 800, ally: true, kind: 'baron', killer: 1, victim: 0 }]
  expect(liveChance(g, { 3031: 3400 }, 900).chance).toBeGreaterThan(ahead)
})

test('finds the lead that was thrown and the minute it turned, from my side', () => {
  const goldDiff = [0, 0, 200, 500, 1500, 3000, 4500, 5000, 5000, 1000, -3000, -6000]
  const m: any = { goldDiff, remake: false, me: 1, players: [{ pid: 1, team: 100 }] }
  const s = matchStory(m)!
  expect(s.best.chance).toBeGreaterThan(0.8)
  expect(s.turn).toMatchObject({ from: 8, to: 11 })
  expect(s.turn!.change).toBeLessThan(0)
  const other = matchStory({ ...m, players: [{ pid: 1, team: 200 }] })!
  expect(other.worst.chance).toBeCloseTo(1 - s.best.chance)
  expect(matchStory({ ...m, remake: true })).toBeNull()
})

test('counters are split around the usual result and ignore tiny samples', () => {
  const rows = [{ championId: 1, games: 5000, wins: 2300 }, { championId: 2, games: 5000, wins: 2700 }, { championId: 3, games: 20, wins: 0 }]
  const { hard, easy } = splitCounters(rows, 0.5)
  expect(hard.map((r) => r.championId)).toEqual([1])
  expect(easy.map((r) => r.championId)).toEqual([2])
})
