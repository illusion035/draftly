import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AutoAccept } from '../src/main/auto-accept'
import { readSession } from '../src/main/draft'
import { Lcu } from '../src/main/lcu'
import { readLive } from '../src/main/live-game'
import { LpHistory } from '../src/main/lp-history'
import { lobbyProblem, Play } from '../src/main/play'
import { absoluteLp, lastSession, lpChange, lpName } from '../src/shared/session'
import type { RankInfo } from '../src/shared/types'
import { makeSession, startMock, type Mock } from './mock-lcu.mjs'

let dir: string, mock: Mock, lcu: Lcu, play: Play, phase: string
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'draftly-'))
  process.env.DRAFTLY_LOCKFILE = path.join(dir, 'lockfile')
  mock = await startMock(process.env.DRAFTLY_LOCKFILE)
  lcu = new Lcu()
  phase = 'None'
  play = new Play(lcu, () => phase, () => {}, 300)
  lcu.on('lobby', (d) => play.onLobby(d))
  lcu.on('search', (d) => play.onSearch(d))
  lcu.on('phase', (p) => { phase = p })
  const ready = new Promise((r) => lcu.once('connected', r))
  lcu.start()
  await ready
  await new Promise((r) => setTimeout(r, 30))
})
afterEach(() => { lcu.stop(); mock.stop(); rmSync(dir, { recursive: true, force: true }) })

test('opens a ranked lobby with roles, searches, and stops', async () => {
  await play.start(420, ['jungle', 'support'])
  await vi.waitFor(() => expect(play.state).toMatchObject({ queueId: 420, positions: ['jungle', 'support'], search: { estimatedSec: 95 } }))
  expect(mock.state.lobby.localMember).toMatchObject({ firstPositionPreference: 'JUNGLE', secondPositionPreference: 'UTILITY' })
  await vi.waitFor(() => expect(phase).toBe('Matchmaking'))
  await expect(play.start(400, ['mid', 'top'])).rejects.toThrow()
  await play.stop()
  await vi.waitFor(() => expect(play.state.search).toBeNull())
})

test('reuses a lobby of the same mode, replaces another one, and skips roles in ARAM', async () => {
  await play.start(400, ['fill', 'fill'])
  expect(mock.state.lobby.localMember).toMatchObject({ firstPositionPreference: 'FILL', secondPositionPreference: 'UNSELECTED' })
  await play.stop()
  await vi.waitFor(() => expect(phase).toBe('Lobby'))
  mock.state.writes.length = 0
  await play.start(400, ['mid', 'fill'])
  expect(mock.state.writes).not.toContain('POST /lol-lobby/v2/lobby')
  await play.stop()
  await vi.waitFor(() => expect(phase).toBe('Lobby'))
  mock.state.writes.length = 0
  await play.start(450, ['mid', 'top'])
  expect(mock.state.writes).toEqual(['POST /lol-lobby/v2/lobby', 'POST /lol-lobby/v2/lobby/matchmaking/search'])
})

test('never searches for a lobby someone else leads, or one that is blocked', async () => {
  mock.state.lobby = { gameConfig: { queueId: 420 }, localMember: { isLeader: false }, members: [{}, {}] }
  await expect(play.start(420, ['mid', 'top'])).rejects.toThrow('лидерът')
  expect(mock.state.writes).toEqual([])
  mock.state.lobby = null
  mock.state.blockedBy = 'TeamSizeRestriction'
  await expect(play.start(420, ['mid', 'top'])).rejects.toThrow('брой играчи')
  expect(mock.state.search).toBeNull()
})

test('explains a leaver penalty', async () => {
  mock.state.searchError = { searchState: 'Error', errors: [{ penaltyTimeRemaining: 290 }] }
  await expect(play.start(420, ['mid', 'top'])).rejects.toThrow('5 мин')
  expect(lobbyProblem({ restrictions: [{ restrictionCode: 'PlayerDodgeRestriction' }] })).toContain('наказание')
  expect(lobbyProblem({ restrictions: [{ restrictionCode: 'TeamDivisionRestriction' }] })).toContain('Ранковете')
})

test('the search clock is steady between client updates', () => {
  play.onSearch({ isCurrentlyInQueue: true, timeInQueue: 10 })
  const first = play.state.search!.startedAt
  play.onSearch({ isCurrentlyInQueue: true, timeInQueue: 10.6 })
  expect(play.state.search!.startedAt).toBe(first)
  play.onSearch({ isCurrentlyInQueue: true, timeInQueue: 60 })
  expect(play.state.search!.startedAt).toBeLessThan(first - 40000)
})

test('accepting by hand works with automation off and after skipping', async () => {
  const a = new AutoAccept(lcu, () => ({ autoAccept: false, acceptDelaySec: 0 }) as any, () => {})
  mock.state.readyCheck = { state: 'InProgress', playerResponse: 'None' }
  a.onReadyCheck(mock.state.readyCheck)
  await a.acceptNow()
  await a.acceptNow()
  expect(a.state?.state).toBe('accepted')
  expect(mock.state.accepted).toBe(1)
})

test('champion select says whose turn it is', () => {
  const s = makeSession()
  s.actions[0][0].isInProgress = true
  s.timer = { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 25000, internalNowInEpochMs: 1_000_000_000 }
  expect(readSession(s)).toMatchObject({ turn: 'pick', endsAt: 1_000_025_000 })
  s.actions[0][0].completed = true
  expect(readSession(s).turn).toBeNull()
})

const live = (riotId: string, champ: string, team: string, position: string, extra = {}) => ({
  riotId, summonerName: riotId, rawChampionName: 'game_character_displayname_' + champ, team, position, level: 6, isDead: false, respawnTimer: 0,
  scores: { kills: 1, deaths: 0, assists: 2, creepScore: 50 }, items: [{ itemID: 1056 }], ...extra
})
const ids: Record<string, number> = { Ahri: 103, Zed: 238 }

test('reads the running game from my side, without player names', () => {
  const raw = {
    activePlayer: { riotId: 'Me#1' }, gameData: { gameTime: 600 },
    allPlayers: [live('Me#1', 'Ahri', 'CHAOS', 'MIDDLE'), live('Foe#2', 'Zed', 'ORDER', 'MIDDLE', { isDead: true, respawnTimer: 12 })],
    events: { Events: [
      { EventName: 'GameStart', EventTime: 0 }, { EventName: 'ChampionKill', EventTime: 300, KillerName: 'Me#1', VictimName: 'Foe#2' },
      { EventName: 'TurretKilled', EventTime: 500, KillerName: 'Minion_T100L1', TurretKilled: 'Turret_T2_L_03_A' }
    ] }
  }
  const g = readLive(raw, (k) => ids[k] ?? 0, 10_000_000)!
  expect(g.startedAt).toBe(9_400_000)
  expect(g.players[0]).toMatchObject({ isMe: true, ally: true, role: 'mid', championId: 103, cs: 50 })
  expect(g.players[1]).toMatchObject({ ally: false, respawnAt: 10_012_000 })
  expect(g.events).toEqual([{ at: 300, ally: true, kind: 'kill', killer: 103, victim: 238 }, { at: 500, ally: false, kind: 'tower', killer: 0, victim: 0 }])
  expect(JSON.stringify(g)).not.toContain('Foe')
  expect(readLive({ allPlayers: [] }, () => 0)).toBeNull()
})

const H = 3600_000
const match = (startH: number, win: boolean, remake = false): any => ({ createdAt: startH * H, duration: 1800, win, remake })

test('a session ends at a long break and counts the losing streak', () => {
  const s = lastSession([match(10, true), match(20, true), match(21, false), match(21.7, true, true), match(22, false), match(23, false)], 24 * H)!
  expect(s).toMatchObject({ wins: 1, losses: 3, lossStreak: 3, current: true, startedAt: 20 * H })
  expect(lastSession([match(1, true)], 24 * H)!.current).toBe(false)
  expect(lastSession([])).toBeNull()
})

test('LP moves across divisions and tiers, and is stored once per change', () => {
  expect(absoluteLp({ tier: 'GOLD', division: 'I', lp: 90 })).toBe(absoluteLp({ tier: 'PLATINUM', division: 'IV', lp: 0 }) - 10)
  expect(absoluteLp({ tier: 'MASTER', division: '', lp: 50 })).toBe(2850)
  expect(lpName(absoluteLp({ tier: 'PLATINUM', division: 'II', lp: 40 }))).toBe('Platinum II')
  const h = new LpHistory(path.join(dir, 'lp'))
  h.open('p')
  const rank = (lp: number): RankInfo => ({ queue: '', tier: 'GOLD', division: 'II', lp, wins: 0, losses: 0 })
  h.record(rank(40), 100); h.record(rank(40), 200); h.record(rank(62), 300)
  const again = new LpHistory(path.join(dir, 'lp'))
  again.open('p')
  expect(again.points.map((p) => p.lp)).toEqual([40, 62])
  expect(lpChange(again.points, 150)).toBe(22)
  expect(lpChange(again.points, 50)).toBeNull()
  expect(lpChange(again.points, 400)).toBeNull()
})
