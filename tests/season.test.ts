import { afterEach, expect, test, vi } from 'vitest'
import { Opgg } from '../src/main/opgg'
import { Seasons } from '../src/main/season'

const rank = (wins: number, losses = 0) => ({ queue: '', tier: 'GOLD', division: 'II', lp: 1, wins, losses })
const own: any = { puuid: 'me', region: 'EUNE', solo: rank(181, 184), flex: null }
const their = (over: any = {}) => ({ profile: vi.fn(async () => ({ gameName: 'Some One', tagLine: 'TAG', solo: rank(217), flex: null, ...over })) }) as any
const answer = (solo: any, flex: any = null) => ({ season: vi.fn(async () => ({ solo, flex })) })
afterEach(() => vi.unstubAllGlobals())

test('the own record comes from the client and is never sent out', async () => {
  const opgg = answer(null)
  expect(await new Seasons(their(), opgg, () => own).get('me')).toEqual({ solo: { wins: 181, losses: 184 }, flex: null })
  expect(opgg.season).not.toHaveBeenCalled()
})

test('others are asked for once, and an older season is left out', async () => {
  const opgg = answer({ wins: 213, losses: 187 })
  const s = new Seasons(their(), opgg, () => own)
  await s.get('a')
  expect(await s.get('a')).toEqual({ solo: { wins: 213, losses: 187 }, flex: null })
  expect(opgg.season).toHaveBeenCalledTimes(1)
  expect(opgg.season).toHaveBeenCalledWith('Some One', 'TAG', 'EUNE')
  expect(await new Seasons(their(), answer({ wins: 300, losses: 280 }), () => own).get('a')).toEqual({ solo: null, flex: null })
})

test('hidden names and unranked players are not looked up, and a failure is tried again', async () => {
  const opgg = answer(null)
  expect(await new Seasons(their({ gameName: '' }), opgg, () => own).get('a')).toBeNull()
  expect(await new Seasons(their({ solo: null }), opgg, () => own).get('a')).toEqual({ solo: null, flex: null })
  expect(opgg.season).not.toHaveBeenCalled()
  const flaky = { season: vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ solo: { wins: 5, losses: 5 }, flex: null }) }
  const s = new Seasons(their(), flaky, () => own)
  vi.spyOn(console, 'error').mockImplementationOnce(() => {})
  expect(await s.get('a')).toBeNull()
  expect(await s.get('a')).toMatchObject({ solo: { wins: 5 } })
})

test('reads the compact OP.GG answer', async () => {
  const text = 'class R: data\nclass Data: summoner\nclass Summoner: league_stats\nclass LeagueStat: game_type,win,lose\n\nR(Data(Summoner([LeagueStat("SOLORANKED",156,156),LeagueStat("FLEXRANKED",null,null)])))'
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { content: [{ type: 'text', text }] } }))))
  expect(await new Opgg('', () => '').season('A', 'B', 'EUNE')).toEqual({ solo: { wins: 156, losses: 156 }, flex: null })
})
