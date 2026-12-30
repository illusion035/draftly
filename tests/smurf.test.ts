import { expect, test, vi } from 'vitest'
import { readLive } from '../src/main/live-game'
import { Scout } from '../src/main/scout'
import { afterLine, hypeLine, liveLine, nextGoal } from '../src/shared/coach'
import { smurfReport } from '../src/shared/smurf'
import type { PlayerFacts } from '../src/shared/types'

const facts = (level: number, tier: string | null, n: number, wins: number, k: number, d: number, a: number): PlayerFacts => ({
  level, rank: tier ? { queue: '', tier, division: 'II', lp: 0, wins: 0, losses: 0 } : null,
  games: Array.from({ length: n }, (_, i) => ({ championId: 1, win: i < wins, kills: k, deaths: d, assists: a }))
})

test('a new account that crushes every game is a smurf, with reasons', () => {
  const r = smurfReport(facts(31, 'GOLD', 20, 17, 19, 2, 6))
  expect(r.verdict).toBe('smurf')
  expect(r.percent).toBeGreaterThanOrEqual(90)
  expect(r.percent).toBeLessThan(100)
  expect(r.reasons.join()).toContain('ниво 31')
})

test('neither a real beginner nor a strong old account is called a smurf', () => {
  expect(smurfReport(facts(31, 'IRON', 20, 8, 4, 8, 5)).verdict).toBe('clean')
  expect(smurfReport(facts(620, 'EMERALD', 20, 15, 12, 3, 7)).verdict).toBe('clean')
  // one great game on an ordinary account is just a great game
  expect(smurfReport(facts(300, 'GOLD', 20, 10, 5, 6, 6), { kills: 25, deaths: 3, assists: 4, role: 'mid' }).verdict).toBe('clean')
})

test('no games to look at gives no certainty', () => {
  const r = smurfReport({ level: 30, rank: null, games: [] })
  expect(r.sample).toBeNull()
  expect(r.percent).toBeLessThan(35)
})

const A = 'a'.repeat(30), B = 'b'.repeat(30), C = 'c'.repeat(30)
const fakeClient = (calls: string[]) => ({
  get: async (url: string) => {
    calls.push(url)
    if (url.includes(C)) throw new Error('404')
    if (url.includes('/summoners/')) return { summonerLevel: url.includes(A) ? 300 : 31 }
    if (url.includes('ranked')) return { queueMap: {} }
    const game = (queueId: number, gameDuration = 1800) => ({ queueId, gameDuration, participants: [{ championId: 5, stats: { win: true, kills: 9, deaths: 1, assists: 2 } }] })
    return { games: { games: [game(420), game(450), game(420, 120)] } }
  }
}) as any

test('player lookup: youngest account first, rift games only, cached, one failure does not stop it', async () => {
  const calls: string[] = []
  const s = new Scout(fakeClient(calls), () => null, () => {})
  s.request([A, B, C, 'bad id/../x'])
  await vi.waitFor(() => expect(s.state[A]?.games).toHaveLength(1))
  expect(s.state[B].games).toHaveLength(1)
  expect(s.state[C]).toBeUndefined()
  const histories = calls.filter((c) => c.includes('match-history'))
  expect(histories.map((c) => c.includes(B))).toEqual([true, false])
  expect(calls.join()).not.toContain('bad id')
  const n = calls.length
  s.request([A, B])
  await new Promise((r) => setTimeout(r, 20))
  expect(calls.length).toBe(n)
})

const livePlayer = (riotId: string, team: string, kills: number, deaths: number, cs: number) => ({
  riotId, championName: 'X', rawChampionName: 'x_X', team, position: 'MIDDLE', level: 9, scores: { kills, deaths, assists: 0, creepScore: cs }, items: []
})
test('live: hidden names stay unidentified, and the line follows the lane', () => {
  const raw = (k: number, d: number, foe: string) => ({ activePlayer: { riotId: 'Me#1' }, gameData: { gameTime: 600 }, allPlayers: [livePlayer('Me#1', 'ORDER', k, d, 90), livePlayer(foe, 'CHAOS', d, k, 60)] })
  const ids = new Map([['Foe#2', B]])
  expect(readLive(raw(5, 0, 'Foe#2'), () => 1, 0, ids)!.players[1].puuid).toBe(B)
  expect(readLive(raw(5, 0, 'X'), () => 1, 0, ids)!.players[1].puuid).toBe('')
  const name = () => 'Zed'
  const ahead = readLive(raw(5, 0, 'Foe#2'), () => 1)!, behind = readLive(raw(0, 5, 'Foe#2'), () => 1)!
  expect(liveLine(ahead, 600, name, false)).toContain('Zed вече умря 5 пъти')
  expect(liveLine(behind, 600, name, true)).toContain('смърф')
  expect(liveLine(behind, 600, name, false)).toContain('води')
})

const metric = (id: string, edge: number, mine = 7) => ({ id, label: id, mine, theirs: 5, edge, format: 'number' })
const game = (at: number, deaths: number): any => ({
  createdAt: at, duration: 1800, me: 1, remake: false, win: false, lanes: [], tips: [],
  players: [{ pid: 1, team: 100, role: 'mid', deaths, championId: 1 }, { pid: 2, team: 200, role: 'mid', deaths: 3, championId: 2 }]
})
test('the goal comes from the weakest area and counts recent games, oldest first', () => {
  const x: any = { games: 5, metrics: [metric('deaths', -0.3), metric('dmg', 0.2)] }
  const g = nextGoal(x, [game(1, 9), game(3, 4), game(2, 5)])!
  expect(g).toMatchObject({ id: 'deaths', title: 'Най-много 5 смърти', hits: [false, true, true] })
  expect(nextGoal({ ...x, metrics: [metric('deaths', 0.1)] }, [])).toBeNull()
})

test('motivation does not invent things', () => {
  expect(hypeLine({ games: 0 } as any, null, () => '', 0)).toBeNull()
  const m = game(1, 9)
  expect(afterLine(m, () => 'Zed', [m.players[1]])).toContain('вероятен смърф')
  expect(afterLine(m, () => 'Zed', [])).not.toContain('смърф')
})
