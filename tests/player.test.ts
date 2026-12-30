import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { Matches } from '../src/main/matches'
import { Players, toGame } from '../src/main/players'
import { parseRiotId, summarize } from '../src/shared/player'

const ID = 'p'.repeat(40)
const raw = (gameId: number, over: any = {}) => ({
  gameId, queueId: 420, mapId: 11, gameCreation: gameId * 1000, gameDuration: 1800, ...over,
  participants: [{ participantId: 1, teamId: 100, championId: 64, spell1Id: 4, spell2Id: 11, timeline: { lane: 'JUNGLE', role: 'NONE' }, stats: { win: gameId % 2 === 0, kills: 6, deaths: 3, assists: 9, champLevel: 16, totalMinionsKilled: 30, neutralMinionsKilled: 150, roleBoundItem: 1209, ...over.stats } }]
})

test('reads a pasted Riot ID, with hidden marks, spaces, or no tag', () => {
  expect(parseRiotId('\u2066Some Name\u2069 #EUW1 ', 'EUNE')).toEqual({ gameName: 'Some Name', tagLine: 'EUW1' })
  expect(parseRiotId('Име', 'EUNE')).toEqual({ gameName: 'Име', tagLine: 'EUNE' })
  expect(parseRiotId(' #TAG', 'EUNE')).toBeNull()
  expect(parseRiotId('Name#', 'EUNE')).toBeNull()
})

test('sums up a history without remakes', () => {
  const s = summarize([toGame(raw(6)), toGame(raw(4)), toGame(raw(3)), toGame(raw(2, { gameDuration: 120 }))])
  expect(s).toMatchObject({ games: 3, wins: 2, streak: 2, kda: { ratio: 5 }, csPerMin: 6, roles: [{ role: 'jungle', games: 3 }] })
  expect(s.champions).toMatchObject([{ championId: 64, games: 3, wins: 2 }])
  expect(summarize([toGame(raw(3)), toGame(raw(2))]).streak).toBe(-1)
  expect(summarize([])).toMatchObject({ games: 0, wins: 0, streak: 0, champions: [] })
  expect(toGame(raw(1, { mapId: 12 })).role).toBeNull()
})

const rank = (q: any) => (q?.tier ? { queue: '', tier: q.tier, division: q.division, lp: q.leaguePoints, wins: q.wins, losses: q.losses } : null)
const client = (privacy = 'PUBLIC') => {
  const get = vi.fn(async (url: string): Promise<any> => {
    if (url.includes('alias')) return { puuid: url.includes('Known') ? ID : '' }
    if (url.includes('summoners/puuid')) return { gameName: 'Known', tagLine: 'X', summonerLevel: 90, profileIconId: 1, privacy }
    if (url.includes('ranked')) return { queueMap: { RANKED_SOLO_5x5: { tier: 'GOLD', division: 'II', leaguePoints: 5, wins: 100, losses: 0, highestTier: 'PLATINUM', highestDivision: 'IV', previousSeasonEndTier: '', previousSeasonEndDivision: 'NA' } } }
    if (url.includes('mastery')) throw new Error('down')
    return { games: { games: [raw(1), raw(2)] } }
  })
  return { get, connected: true } as any
}

test('finds and loads another player once, newest game first', async () => {
  const lcu = client(), p = new Players(lcu, rank)
  expect(await p.find('Known#X', 'EUNE')).toEqual({ puuid: ID })
  expect(await p.find('Nobody', 'EUNE')).toEqual({ error: expect.stringContaining('Nobody#EUNE') })
  expect(await p.profile(ID)).toMatchObject({ level: 90, hidden: false, solo: { tier: 'GOLD', peak: { tier: 'PLATINUM', division: 'IV' }, lastSeason: null }, flex: null, masteries: [] })
  expect((await p.games(ID)).map((g) => g.gameId)).toEqual([2, 1])
  const calls = lcu.get.mock.calls.length
  await p.games(ID)
  expect(lcu.get.mock.calls.length).toBe(calls)
  await expect(p.profile('../x')).rejects.toThrow()
})

test('a private history is not requested; a failed load can be tried again', async () => {
  const hidden = client('PRIVATE')
  expect(await new Players(hidden, rank).games(ID)).toEqual([])
  expect(hidden.get.mock.calls.some(([u]: any) => u.includes('match-history'))).toBe(false)
  const lcu = client(), p = new Players(lcu, rank)
  lcu.get.mockRejectedValueOnce(new Error('down'))
  await expect(p.profile(ID)).rejects.toThrow()
  expect((await p.profile(ID)).level).toBe(90)
})

test('own history goes past the first page although the client repeats one answer', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'draftly-'))
  const all = Array.from({ length: 45 }, (_, i) => 45 - i)
  const get = vi.fn(async (url: string): Promise<any> => {
    if (url.includes('current-summoner/matches')) return { games: { games: all.map((id) => raw(id)) } }
    const id = Number(url.split('/').at(-1))
    if (url.includes('timelines')) return { frames: [] }
    return { ...raw(id), participantIdentities: [{ participantId: 1, player: { puuid: ID } }] }
  })
  const m = new Matches({ get } as any, dir, () => {})
  await m.open(ID)
  expect(m.state).toMatchObject({ exhausted: false, error: null })
  expect(m.state.items.map((x) => x.gameId)).toEqual(all.slice(0, 20))
  await m.loadMore()
  expect(m.state.items).toHaveLength(40)
  await m.loadMore()
  expect(m.state).toMatchObject({ exhausted: true, items: { length: 45 } })
  all.unshift(46)
  await m.refresh()
  expect(m.newestId()).toBe(46)

  const again = new Matches({ get: async () => { throw new Error('closed') } } as any, dir, () => {})
  await again.open(ID)
  expect(again.state.items).toHaveLength(46)
  rmSync(dir, { recursive: true, force: true })
})
