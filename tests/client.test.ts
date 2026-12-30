import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AutoAccept } from '../src/main/auto-accept'
import { Draft } from '../src/main/draft'
import { Lcu } from '../src/main/lcu'
import { nextItem } from '../src/shared/build'
import { spellPair } from '../src/shared/spells'
import type { Build, RunePage, Settings } from '../src/shared/types'
import { makeSession, startMock, type Mock } from './mock-lcu.mjs'

let dir: string, mock: Mock, lcu: Lcu
let settings: Settings
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const inProgress = { state: 'InProgress', playerResponse: 'None' }
const page = (keystone: number): RunePage => ({ primaryStyle: 8100, subStyle: 8200, perks: [keystone, 8139, 8140, 8106, 8210, 8226, 5005, 5008, 5001], games: 500, winRate: 0.52 })

beforeEach(async () => {
  settings = { autoAccept: true, acceptDelaySec: 0, autoRunes: true, autoItems: true, autoSpells: true, flashSlot: 'left', focusOnDraft: false, notifications: false, stopAfter: 2, queueId: 420, positions: null, language: 'bg' }
  dir = mkdtempSync(path.join(tmpdir(), 'draftly-'))
  process.env.DRAFTLY_LOCKFILE = path.join(dir, 'lockfile')
  mock = await startMock(process.env.DRAFTLY_LOCKFILE)
  lcu = new Lcu()
  const ready = new Promise((r) => lcu.once('connected', r))
  lcu.start()
  await ready
  await sleep(30)
})
afterEach(() => { lcu.stop(); mock.stop(); rmSync(dir, { recursive: true, force: true }) })

function accepter() {
  const a = new AutoAccept(lcu, () => settings, () => {})
  lcu.on('readyCheck', (d) => a.onReadyCheck(d))
  return a
}

test('accepts a found match exactly once', async () => {
  const a = accepter()
  mock.set('readyCheck', inProgress)
  mock.set('readyCheck', { ...inProgress, timer: 1 })
  await vi.waitFor(() => expect(a.state?.state).toBe('accepted'))
  expect(mock.state.accepted).toBe(1)
  mock.set('readyCheck', null)
  await vi.waitFor(() => expect(a.state).toBeNull())
  mock.set('readyCheck', inProgress)
  await vi.waitFor(() => expect(mock.state.accepted).toBe(2))
})

test('does not accept when switched off, skipped, or declined in the client', async () => {
  const a = accepter()
  settings.autoAccept = false
  mock.set('readyCheck', inProgress)
  await vi.waitFor(() => expect(a.state?.state).toBe('manual'))
  mock.set('readyCheck', null)
  await vi.waitFor(() => expect(a.state).toBeNull())

  settings.autoAccept = true
  settings.acceptDelaySec = 1
  mock.set('readyCheck', inProgress)
  await vi.waitFor(() => expect(a.state?.state).toBe('pending'))
  a.skip()
  mock.set('readyCheck', null)
  await vi.waitFor(() => expect(a.state).toBeNull())

  mock.set('readyCheck', inProgress)
  await vi.waitFor(() => expect(a.state?.state).toBe('pending'))
  mock.set('readyCheck', { state: 'InProgress', playerResponse: 'Declined' })
  await sleep(1200)
  expect(a.state?.state).toBe('skipped')
  expect(mock.state.accepted).toBe(0)
})

const names: Record<number, string> = { 103: 'Ahri', 238: 'Zed', 134: 'Syndra' }
const row = (championId: number) => ({ championId, games: 1000, wins: 500, tier: 1 })
function drafter() {
  const advisor: any = {
    meta: async () => ({ top: [], jungle: [], mid: [row(103), row(238), row(134)], adc: [], support: [] }),
    picks: async () => [], bans: async () => [], compare: async () => null,
    build: async (championId: number, role: any, opponentId: number | null): Promise<Build> => ({
      championId, role, opponentId, source: opponentId ? 'matchup' : 'general', runes: opponentId === 238 ? [page(8128), page(9923)] : [page(8112), page(9923)],
      spells: { ids: [opponentId === 238 ? 21 : 14, 4], games: 500, winRate: 0.5 }, starter: null, boots: null, core: { ids: [6655, 3157], games: 900, winRate: 0.53 }, bootOptions: [3020], later: opponentId === 238 ? [3157, 3102] : [3089], laterVersus: opponentId === 238, skillOrder: [], tip: null, matchup: null
    })
  }
  const d = new Draft({ lcu, advisor: async () => advisor, settings: () => settings, myRecords: () => new Map(), championName: (id) => names[id] ?? '', changed: () => {} })
  lcu.on('champSelect', (s) => d.onSession(s))
  return d
}
const ours = () => mock.state.pages.filter((p: any) => p.name.startsWith('Draftly'))

test('sets runes on lock-in, updates them for the lane opponent, and leaves other pages alone', async () => {
  mock.state.pages = [{ id: 1, name: 'My page', isDeletable: true, current: true }]
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, false] } }))
  await vi.waitFor(() => expect(d.state?.build?.championId).toBe(103))
  await sleep(50)
  expect(ours()).toHaveLength(0)

  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(ours()[0]?.selectedPerkIds[0]).toBe(8112))
  mock.set('session', makeSession({ picks: { 0: [103, true], 6: [238, true] } }))
  await vi.waitFor(() => expect(ours()[0]?.selectedPerkIds[0]).toBe(8128))
  expect(d.state?.opponentId).toBe(238)
  expect(ours()).toHaveLength(1)
  expect(ours()[0]).toMatchObject({ current: true, name: 'Draftly: Ahri vs Zed' })
  expect(mock.state.pages.find((p: any) => p.id === 1)?.name).toBe('My page')
})

test('a page chosen by hand is not overwritten by automation', async () => {
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.runeStatus.state).toBe('applied'))
  await d.apply(d.state!.build!, 1)
  mock.set('session', makeSession({ picks: { 0: [103, true], 5: [238, true] } }))
  await vi.waitFor(() => expect(d.state?.opponentId).toBe(238))
  await sleep(80)
  expect(ours()[0].selectedPerkIds[0]).toBe(9923)
})

test('reports a full rune inventory instead of deleting a page', async () => {
  mock.state.pages = [{ id: 1, name: 'My page', isDeletable: true, current: true }]
  mock.state.canAdd = false
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.runeStatus.state).toBe('error'))
  expect(mock.state.writes.filter((w: string) => w.includes('perks'))).toEqual([])
})

test('a guessed opponent survives timer updates; leaving the draft clears it', async () => {
  const d = drafter()
  const s = makeSession({ picks: { 5: [238, true] } })
  mock.set('session', s)
  await vi.waitFor(() => expect(d.state?.opponentId).toBe(238))
  mock.set('session', { ...s, timer: { phase: 'FINALIZATION' } })
  await vi.waitFor(() => expect(d.state?.phase).toBe('FINALIZATION'))
  expect(d.state?.enemies[0].role).toBe('mid')
  mock.set('session', null)
  await vi.waitFor(() => expect(d.state).toBeNull())
})

test('accepts when switched on after the match was found', async () => {
  settings.autoAccept = false
  const a = accepter()
  mock.set('readyCheck', inProgress)
  await vi.waitFor(() => expect(a.state?.state).toBe('manual'))
  settings.autoAccept = true
  a.settingsChanged()
  await vi.waitFor(() => expect(a.state?.state).toBe('accepted'))
  expect(mock.state.accepted).toBe(1)
})

test('accepts without any event from the client, and tries again after an error', async () => {
  const a = accepter()
  mock.state.eventsOff = true
  mock.state.acceptFails = 1
  mock.state.readyCheck = inProgress
  a.onPhase('ReadyCheck')
  await vi.waitFor(() => expect(a.state?.state).toBe('accepted'), 3000)
  expect(mock.state.accepted).toBe(1)
  a.onPhase('Lobby')
  expect(a.state).toBeNull()
})

test('time already on screen counts towards the delay; switching off stops it', async () => {
  settings.acceptDelaySec = 5
  const a = accepter()
  mock.set('readyCheck', { ...inProgress, timer: 4 })
  await vi.waitFor(() => expect(a.state?.state).toBe('pending'))
  expect(a.state!.acceptAt! - Date.now()).toBeLessThan(1100)
  settings.autoAccept = false
  a.settingsChanged()
  await sleep(1300)
  expect(a.state?.state).toBe('manual')
  expect(mock.state.accepted).toBe(0)
})

test('puts one item set in the shop, follows the opponent, and keeps the player\'s own sets', async () => {
  const own = { uid: 'x', title: 'My set', blocks: [{ type: 'a', items: [{ id: '1001', count: 1 }] }], preferredItemSlots: [{ id: '3089', preferredItemSlot: 2 }] }
  mock.state.itemSets.itemSets = [own]
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, false] } }))
  await vi.waitFor(() => expect(d.state?.build?.championId).toBe(103))
  await sleep(50)
  expect(mock.state.itemSets.itemSets).toEqual([own])
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(mock.state.itemSets.itemSets[1]?.title).toBe('Draftly: Ahri'))
  mock.set('session', makeSession({ picks: { 0: [103, true], 6: [238, true] } }))
  await vi.waitFor(() => expect(mock.state.itemSets.itemSets[1]?.title).toBe('Draftly: Ahri vs Zed'))
  await vi.waitFor(() => expect(d.itemStatus.state).toBe('applied'))
  expect(mock.state.itemSets).toMatchObject({ accountId: 5, itemSets: [own, { associatedChampions: [103], associatedMaps: [11] }] })
  expect(mock.state.itemSets.itemSets).toHaveLength(2)
  expect(mock.state.itemSets.itemSets[1].blocks.map((b: any) => b.items.map((i: any) => i.id))).toEqual([['6655', '3157'], ['3020'], ['3157', '3102'], ['2055', '2003']])
})

test('writes no items when switched off, or when the client does not return the current sets', async () => {
  settings.autoItems = false
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.runeStatus.state).toBe('applied'))
  expect(d.itemStatus.state).toBe('idle')
  mock.state.itemSets = { message: 'odd' }
  await d.applyItems(d.state!.build!)
  expect(d.itemStatus.state).toBe('error')
  expect(mock.state.writes.some((w: string) => w.includes('item-sets'))).toBe(false)
})

test('the next item skips what is owned, also in its evolved form', () => {
  const b: any = { core: { ids: [3003, 3157] }, bootOptions: [3020, 3111], later: [3089] }
  const stat = { boots: [3020, 3111, 3158], evolved: { 3040: 3003 } }
  expect(nextItem(b, [], stat)).toBe(3003)
  expect(nextItem(b, [3040], stat)).toBe(3020)
  expect(nextItem(b, [3040, 3158], stat)).toBe(3157)
  expect(nextItem(b, [3040, 3158, 3157, 3089], stat)).toBeNull()
})

const turnSession = (ban: boolean, inProgress = true) => {
  const s = makeSession({ picks: { 5: [238, true] } })
  s.actions.unshift([{ id: 1, type: 'ban', actorCellId: 0, championId: 0, completed: !ban, isInProgress: ban }])
  s.actions[1][0].isInProgress = !ban && inProgress
  return s
}

test('a click only shows the champion; locking is a separate step', async () => {
  const d = drafter()
  mock.set('session', turnSession(false))
  await vi.waitFor(() => expect(d.state?.canPick).toBe(true))
  expect(await d.choose(103, 'pick', false)).toBeNull()
  await vi.waitFor(() => expect(d.state?.myChampionId).toBe(103))
  expect(d.state?.locked).toBe(false)
  expect(await d.choose(103, 'pick', true)).toBeNull()
  await vi.waitFor(() => expect(d.state?.locked).toBe(true))
  expect(d.state?.canPick).toBe(false)
  expect(await d.choose(134, 'pick', true)).toBeTruthy()
  expect(mock.state.session.actions[1][0].championId).toBe(103)
})

test('before my turn a champion can be shown but not locked', async () => {
  const d = drafter()
  mock.set('session', turnSession(false, false))
  await vi.waitFor(() => expect(d.state?.canPick).toBe(true))
  expect(await d.choose(103, 'pick', true)).toBeTruthy()
  expect(await d.choose(103, 'pick', false)).toBeNull()
  await vi.waitFor(() => expect(d.state?.myChampionId).toBe(103))
  expect(mock.state.session.actions[1][0].completed).toBe(false)
})

test('locks a champion that was already shown before the turn', async () => {
  const d = drafter()
  const s = turnSession(false)
  // Taken from a real draft: the intent also stands in the action, the champion itself is still 0.
  s.actions[1][0].championId = s.myTeam[0].championPickIntent = 103
  mock.set('session', s)
  await vi.waitFor(() => expect(d.state?.turn).toBe('pick'))
  expect(await d.choose(103, 'pick', true)).toBeNull()
  expect(mock.state.session.actions[1][0]).toMatchObject({ championId: 103, completed: true })
  await vi.waitFor(() => expect(d.state?.locked).toBe(true))
})

test('never locks the previous champion when the client ignores the new one', async () => {
  const d = drafter()
  mock.set('session', turnSession(false))
  await d.choose(103, 'pick', false)
  mock.state.unavailable = [134]
  expect(await d.choose(134, 'pick', true)).toBeTruthy()
  expect(mock.state.session.actions[1][0]).toMatchObject({ championId: 103, completed: false })
})

test('bans only on the ban turn, and does not touch the pick', async () => {
  const d = drafter()
  mock.set('session', turnSession(true))
  await vi.waitFor(() => expect(d.state?.turn).toBe('ban'))
  expect(await d.choose(134, 'ban', false)).toBeNull()
  await vi.waitFor(() => expect(d.state?.banChampionId).toBe(134))
  expect(await d.choose(134, 'ban', true)).toBeNull()
  expect(mock.state.session.actions[1][0].championId).toBe(0)
  expect(await d.choose(238, 'ban', true)).toBeTruthy()
})

const mySpells = () => { const me = mock.state.session.myTeam[0]; return [me.spell1Id, me.spell2Id] }
/** changes the session the way the client does: everything already in it stays */
const change = (edit: (s: any) => void) => { const s = structuredClone(mock.state.session); edit(s); mock.set('session', s) }
const spellWrites = () => mock.state.writes.filter((w: string) => w.includes('my-selection')).length

test('sets the spells on lock-in with Flash on the left, and follows the opponent', async () => {
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, false] } }))
  await vi.waitFor(() => expect(d.state?.build?.championId).toBe(103))
  await sleep(50)
  expect(mySpells()).toEqual([7, 4])
  change((s) => { s.actions[0][0].completed = true })
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('applied'))
  expect(mySpells()).toEqual([4, 14])
  change((s) => { s.theirTeam[1].championId = 238 })
  await vi.waitFor(() => expect(mySpells()).toEqual([4, 21]))
})

test('moving Flash to the right takes effect at once', async () => {
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('applied'))
  settings.flashSlot = 'right'
  d.settingsChanged()
  await vi.waitFor(() => expect(mySpells()).toEqual([14, 4]))
})

test('spells changed by hand are kept; only Flash moves, and the button brings the advice back', async () => {
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('applied'))
  await sleep(50)
  change((s) => { s.myTeam[0].spell2Id = 6 })
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('idle'))
  change((s) => { s.theirTeam[1].championId = 238 })
  await vi.waitFor(() => expect(d.state?.opponentId).toBe(238))
  await sleep(80)
  expect(mySpells()).toEqual([4, 6])
  settings.flashSlot = 'right'
  d.settingsChanged()
  await vi.waitFor(() => expect(mySpells()).toEqual([6, 4]))
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('applied'))
  await d.chooseSpells(d.state!.build!)
  expect(mySpells()).toEqual([21, 4])
})

test('leaves the spells alone when switched off, and reports when the client ignores them', async () => {
  settings.autoSpells = false
  const d = drafter()
  mock.set('session', makeSession({ picks: { 0: [103, true] } }))
  await vi.waitFor(() => expect(d.runeStatus.state).toBe('applied'))
  expect(spellWrites()).toBe(0)
  mock.state.spellsIgnored = true
  settings.autoSpells = true
  d.settingsChanged()
  await vi.waitFor(() => expect(d.spellStatus.state).toBe('error'), 3000)
  expect(spellWrites()).toBe(1)
})

test('a jungler always gets Smite, a laner never does', () => {
  const b = (role: any, ...ids: number[]) => ({ role, spells: { ids, games: 1, winRate: 0 } })
  expect(spellPair(b('jungle', 11, 4), 'left')).toEqual([4, 11])
  expect(spellPair(b('jungle', 14, 4), 'right')).toEqual([11, 4])
  expect(spellPair(b('top', 11, 4), 'left')).toBeNull()
  expect(spellPair(b(null, 32, 4), 'left')).toEqual([4, 32])
  expect(spellPair(b('top', 6, 14), 'left')).toEqual([6, 14])
  expect(spellPair({ role: 'top', spells: null }, 'left')).toBeNull()
})
