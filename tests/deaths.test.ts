import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { Matches } from '../src/main/matches'
import { deathReport, findDeaths, forward, isMistake, zoneOf } from '../src/shared/deaths'
import type { Death, MatchAnalysis, Player, Role } from '../src/shared/types'

const ROLES: Role[] = ['top', 'jungle', 'mid', 'adc', 'support']
const players = Array.from({ length: 10 }, (_, i) => ({ pid: i + 1, team: i < 5 ? 100 : 200, championId: i + 1, role: ROLES[i % 5] })) as Player[]
const kill = (victimId: number, sec: number, x: number, y: number, killerId: number, assists: number[] = []) => ({ type: 'CHAMPION_KILL', victimId, killerId, assistingParticipantIds: assists, timestamp: sec * 1000, position: { x, y } })
const line = (...events: any[]) => ({ frames: [{ events }] })
const death = (o: Partial<Death> = {}): Death => ({ at: 600, x: 0.5, y: 0.5, by: [8], lost: null, ...o })
const match = (gameId: number, me: Death[], rival: Death[]) => ({ gameId, mapId: 11, me: 3, players, remake: false, duration: 1800, deaths: { me, rival } }) as unknown as MatchAnalysis

test('both teams see their own base bottom left, with top lane on top', () => {
  const t = line(kill(3, 60, 700, 13000, 8), kill(8, 90, 1700, 14300, 3))
  const blue = findDeaths({ mapId: 11, me: 3, players }, t)!, red = findDeaths({ mapId: 11, me: 8, players }, t)!
  expect(blue.me[0]).toMatchObject({ at: 60, by: [8] })
  expect(zoneOf(blue.me[0])).toBe('top')
  expect(zoneOf(red.me[0])).toBe('top')
  expect(red.rival).toEqual(blue.me)
  // Near the red base: deep forward for blue, home for red.
  const deep = line(kill(3, 1, 13000, 13000, 8), kill(8, 2, 13000, 13000, 3))
  const d = findDeaths({ mapId: 11, me: 3, players }, deep)!
  expect([zoneOf(d.me[0]), forward(d.me[0]), zoneOf(d.rival![0])]).toEqual(['enemyBase', true, 'ownBase'])
})

test('a death counts for an objective only when the enemy takes it within a minute', () => {
  const dragon = (killerId: number, sec: number) => ({ type: 'ELITE_MONSTER_KILL', monsterType: 'DRAGON', killerId, timestamp: sec * 1000 })
  const lost = (killerId: number, sec: number) => findDeaths({ mapId: 11, me: 3, players }, line(kill(3, 600, 7000, 7000, 8), dragon(killerId, sec)))!.me[0].lost
  expect([lost(7, 640), lost(7, 670), lost(7, 590), lost(2, 640)]).toEqual(['dragon', null, null, null])
  expect(findDeaths({ mapId: 12, me: 3, players }, line(kill(3, 1, 1, 1, 8)))).toBeNull()
  expect(findDeaths({ mapId: 11, me: 3, players }, null)).toBeNull()
})

test('names places and mistakes', () => {
  expect([[0.5, 0.5], [0.3, 0.68], [0.35, 0.85], [0.3, 0.5], [0.9, 0.1]].map(([x, y]) => zoneOf({ x, y }))).toEqual(['mid', 'river', 'enemyJungle', 'ownJungle', 'bot'])
  const c = (d: Death, prev: Death | null = null) => ({ d, prev, m: match(1, [], []) })
  expect(isMistake('gank', c(death({ by: [8, 7] })), 'mid')).toBe(true)
  expect(isMistake('gank', c(death({ by: [8] })), 'mid')).toBe(false)
  expect(isMistake('gank', c(death({ by: [7] })), 'jungle')).toBe(false)
  expect(isMistake('again', c(death({ at: 700 }), death({ at: 600 })), 'mid')).toBe(true)
})

test('only what happens more often than to the opponents is a mistake', () => {
  const group = death({ by: [6, 7, 8] })
  const worse = deathReport(Array.from({ length: 10 }, (_, i) => match(i, [group, group], [group])))!
  expect(worse).toMatchObject({ games: 10, perGame: 2, rivalPerGame: 1 })
  expect(worse.mistakes.find((x) => x.id === 'caught')).toEqual({ id: 'caught', count: 20, perGame: 2, rivalPerGame: 1 })
  expect(worse.curve[2]).toEqual({ me: 2, rival: 1 })
  expect(deathReport(Array.from({ length: 10 }, (_, i) => match(i, [group], [group])))!.mistakes).toEqual([])
  expect(deathReport([])).toBeNull()
})

test('games saved before the map existed are filled in once and kept', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'draftly-deaths-')), id = 'q'.repeat(40)
  try {
    const get = vi.fn(async (url: string): Promise<any> => {
      if (url.includes('timelines')) return line(kill(1, 300, 7000, 7000, 6))
      if (url.includes('games/')) return { gameId: 5, queueId: 420, mapId: 11, gameCreation: 1, gameDuration: 1800, participants: Array.from({ length: 10 }, (_, i) => ({ participantId: i + 1, teamId: i < 5 ? 100 : 200, championId: i + 1, spell1Id: 4, spell2Id: 14, stats: { win: i < 5, kills: 1, deaths: 1, assists: 1 } })), participantIdentities: Array.from({ length: 10 }, (_, i) => ({ participantId: i + 1, player: { puuid: i ? `x${i}` : id } })) }
      return { games: { games: [{ gameId: 5 }] } }
    })
    const open = async () => { const m = new Matches({ get } as any, dir, () => {}); await m.open(id); return m.state.items }
    expect((await open())[0].deaths?.me).toHaveLength(1)
    const file = path.join(dir, 'v2', id, '5.json')
    const old = JSON.parse(readFileSync(file, 'utf8')); delete old.deaths
    ;(await import('node:fs')).writeFileSync(file, JSON.stringify(old))
    expect((await open())[0].deaths?.me).toHaveLength(1)
    const asked = get.mock.calls.length
    expect((await open())[0].deaths?.me).toHaveLength(1)
    expect(get.mock.calls.slice(asked).filter(([u]) => u.includes('timelines'))).toHaveLength(0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
