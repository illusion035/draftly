import { opggName } from '../src/main/opgg'
import { expect, test } from 'vitest'
import { parseCompact } from '../src/main/opgg'
import { analyzeMatch, matchTips, judgeLane, turnedBy } from '../src/shared/analysis'
import { guessRoles, rankRunes, suggestBans, suggestPicks, type Meta } from '../src/shared/draft-logic'
import { buildInsights } from '../src/shared/insights'
import { ROLES } from '../src/shared/types'

test('parses the compact OP.GG format', () => {
  const text = 'class R: data\nclass D: rows,meta\nclass Row: id,name,wr\n\nR(D([Row(1,"Kai\'Sa, \\"x\\"",0.51),Row(2,"Dr. Mundo",-1e-2)],null))'
  expect(parseCompact(text)).toEqual({ data: { rows: [{ id: 1, name: 'Kai\'Sa, "x"', wr: 0.51 }, { id: 2, name: 'Dr. Mundo', wr: -0.01 }], meta: null } })
  expect(() => parseCompact('class R: a\n\nR([1,2')).toThrow()
})

test('grades lanes symmetrically', () => {
  expect(judgeLane('mid', 100, 100)).toMatchObject({ level: 0, winner: null })
  expect(judgeLane('mid', 1500, 1000)).toMatchObject({ level: 2, winner: 100 })
  expect(judgeLane('mid', -1500, -1000)).toMatchObject({ level: 2, winner: 200 })
  expect(judgeLane('top', 3000, 2500).level).toBe(3)
})

const QUEST = [1220, 1209, 1206, 3006, 1208]
/** pid 1-5 blue and 6-10 red, in role order; blue mid (pid 3) is me and leads the lane */
function game() {
  const participants = Array.from({ length: 10 }, (_, i) => ({
    participantId: i + 1, teamId: i < 5 ? 100 : 200, championId: i + 1, spell1Id: 4, spell2Id: i % 5 === 1 ? 11 : 14, timeline: { lane: 'NONE', role: 'DUO' },
    stats: {
      win: i < 5, kills: i === 2 ? 10 : 2, deaths: i === 7 ? 9 : 3, assists: 5, totalMinionsKilled: i % 5 === 4 ? 30 : 180, neutralMinionsKilled: 0, goldEarned: 10000,
      totalDamageDealtToChampions: 15000, visionScore: 20, damageDealtToObjectives: 5000, visionWardsBoughtInGame: 1, champLevel: 15, roleBoundItem: QUEST[i % 5]
    }
  }))
  const frames = Array.from({ length: 31 }, (_, minute) => ({
    events: minute === 5 ? [{ type: 'CHAMPION_KILL', killerId: 3, victimId: 8, assistingParticipantIds: [], timestamp: 300000 }] : [],
    participantFrames: Object.fromEntries(participants.map((p) => [p.participantId, {
      totalGold: 500 + minute * (p.participantId === 3 ? 500 : 350), xp: minute * (p.participantId === 3 ? 600 : 500), minionsKilled: minute * 6, jungleMinionsKilled: 0
    }]))
  }))
  return {
    game: { gameId: 1, queueId: 420, mapId: 11, gameCreation: 1, gameDuration: 1800, participants, participantIdentities: participants.map((p) => ({ participantId: p.participantId, player: { puuid: 'p' + p.participantId, gameName: 'P' + p.participantId } })) },
    timeline: { frames }
  }
}

test('analyses a full match: roles, lane result, MVP and tips', () => {
  const g = game()
  const m = analyzeMatch(g.game, g.timeline, 'p3')!
  expect(m.players.slice(0, 5).map((p) => p.role)).toEqual(ROLES)
  expect(m.lanes).toHaveLength(5)
  expect(m.lanes.find((l) => l.role === 'mid')).toMatchObject({ winner: 100, level: 2, goldDiff: 2100, xpDiff: 1400, minute: 14 })
  expect(m.lanes.filter((l) => l.role !== 'mid').every((l) => l.level === 0)).toBe(true)
  expect(m.players.find((p) => p.badge === 'MVP')?.pid).toBe(3)
  const svp = m.players.filter((p) => p.badge === 'ACE'), losers = m.players.filter((p) => !p.win)
  expect(svp).toHaveLength(1)
  expect(svp[0]).toMatchObject({ win: false, score: Math.max(...losers.map((p) => p.score)) })
  expect(m.players.find((p) => p.pid === 8)).toMatchObject({ earlyDeaths: 1 })
  expect(matchTips(m).some((t) => t.title === 'Гапна опонента си')).toBe(true)
  expect(m.goldDiff[14]).toBe(2100)
})

test('the same match from the loser side says the lane was lost', () => {
  const g = game()
  expect(matchTips(analyzeMatch(g.game, g.timeline, 'p8')!)[0]).toMatchObject({ kind: 'bad', title: 'Опонентът те гапна' })
})

test('survives a missing timeline, a remake and a stranger', () => {
  const g = game()
  expect(analyzeMatch(g.game, null, 'p3')).toMatchObject({ lanes: [], goldDiff: [] })
  expect(analyzeMatch({ ...g.game, gameDuration: 200 }, g.timeline, 'p3')).toMatchObject({ remake: true, lanes: [] })
  expect(matchTips(analyzeMatch({ ...g.game, gameDuration: 200 }, g.timeline, 'p3')!)).toEqual([])
  expect(analyzeMatch(g.game, g.timeline, 'nobody')).toBeNull()
})

test('insights compare me with my lane opponents and need five games', () => {
  const g = game()
  const m = analyzeMatch(g.game, g.timeline, 'p3')!
  expect(buildInsights([m]).metrics).toEqual([])
  const x = buildInsights(Array(5).fill(m))
  expect(x).toMatchObject({ games: 5, wins: 5, mainRole: 'mid', lanes: { gapped: 5, total: 5 }, whenAhead: { games: 5, wins: 5 } })
  expect(x.metrics.find((k) => k.id === 'deaths')!.edge).toBeGreaterThan(0)
  expect(buildInsights([]).games).toBe(0)
})

const r = (championId: number, games: number, wins = games / 2) => ({ championId, games, wins, tier: 2 })
const meta: Meta = { top: [r(1, 900), r(2, 500)], jungle: [r(3, 900)], mid: [r(1, 100), r(4, 900)], adc: [r(5, 900)], support: [r(6, 900), r(4, 300)] }

test('guesses enemy roles from where champions are played', () => {
  expect(guessRoles([1, 4], meta)).toEqual(['top', 'mid'])
  expect(guessRoles([6, 5, 4, 3, 1], meta)).toEqual(['support', 'adc', 'mid', 'jungle', 'top'])
  expect(guessRoles([], meta)).toEqual([])
})

test('pick advice follows the matchup, hides taken champions and distrusts tiny samples', () => {
  const list = suggestPicks({
    meta: [r(1, 10000), r(2, 10000), r(3, 10000), r(4, 10000)],
    opponentCounters: [{ championId: 1, games: 5000, wins: 2250 }, { championId: 2, games: 4, wins: 0 }, { championId: 3, games: 5000, wins: 2800 }],
    mine: new Map(), unavailable: new Set([4]), pickable: null
  })
  expect(list.map((s) => s.championId)).toEqual([1, 2, 3])
  expect(list[0].matchup!.winRate).toBeCloseTo(0.55)
})

test('ban advice lists only losing matchups', () => {
  const bans = suggestBans([{ championId: 1, games: 5000, wins: 2200 }, { championId: 2, games: 5000, wins: 2700 }], [r(1, 1000), r(2, 1000)], new Set())
  expect(bans.map((b) => b.championId)).toEqual([1])
})

test('rune ranking ignores lucky small samples and broken pages', () => {
  const p = (k: number, games: number, winRate: number, n = 9) => ({ primaryStyle: 1, subStyle: 2, perks: Array(n).fill(k), games, winRate })
  const out = rankRunes([p(1, 1000, 0.51), p(2, 800, 0.54), p(3, 5, 1), p(4, 900, 0.9, 8), p(2, 100, 0.5)])
  expect(out.map((x) => x.perks[0])).toEqual([2, 1])
})

test('champion names are spelled the way the statistics expect', () => {
  expect(['Lee Sin', "Kha'Zix", 'Dr. Mundo', 'Nunu & Willump', 'Renata Glasc', 'Wukong', 'Ahri'].map(opggName))
    .toEqual(['LEE_SIN', 'KHAZIX', 'DR_MUNDO', 'NUNU', 'RENATA', 'WUKONG', 'AHRI'])
})

test('a player who was behind at 14 minutes but finished ahead is not the loser', () => {
  // Real numbers: Lillia against Lee Sin.
  const p = (pid: number, team: 100 | 200, gold: number, score: number) => ({ pid, team, gold, score }) as any
  const lane = { role: 'jungle', blue: 2, red: 7, minute: 14, goldDiff: -1247, xpDiff: -72, csDiff: 8, points: -1518, level: 1, winner: 200 } as const
  const turned = (blue: [number, number], red: [number, number]) => turnedBy({ players: [p(2, 100, ...blue), p(7, 200, ...red)] }, lane)
  expect(turned([13226, 7.3], [12367, 6.5])).toBe(100)
  expect(turned([12400, 7.3], [12367, 6.5])).toBeNull()
  expect(turned([13226, 6], [12367, 6.5])).toBeNull()
  expect(turnedBy({ players: [p(2, 100, 1, 1), p(7, 200, 2, 2)] }, { ...lane, winner: 100 })).toBe(200)
  expect(turnedBy({ players: [p(2, 100, 1, 1), p(7, 200, 2, 2)] }, { ...lane, level: 0, winner: null })).toBeNull()
})
