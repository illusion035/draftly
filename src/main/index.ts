import { tr } from '../shared/i18n'
import { app, BrowserWindow, ipcMain, Notification, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { TeamCompare } from '../shared/team'
import type { AppState, Build, ExploreQuery, ExploreResult, Position, Profile, RankInfo, Role, Settings, StaticData, TeamPick } from '../shared/types'
import { Advisor } from './advisor'
import { BookStore } from './book'
import { AutoAccept } from './auto-accept'
import { Draft } from './draft'
import { Lcu } from './lcu'
import { LiveWatcher } from './live-game'
import { LpHistory } from './lp-history'
import { openLog } from './log'
import { Matches } from './matches'
import { Opgg } from './opgg'
import { Play } from './play'
import { Players } from './players'
import { Seasons } from './season'
import { Scout } from './scout'
import { SettingsStore } from './settings'
import { loadStatic } from './static-data'

if (process.env.DRAFTLY_DATA) app.setPath('userData', process.env.DRAFTLY_DATA)
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

function start(): void {
  const data = app.getPath('userData')
  const cache = path.join(data, 'stats')
  openLog(path.join(data, 'draftly.log'))
  const settings = new SettingsStore(path.join(data, 'settings.json'))
  const book = new BookStore(path.join(data, 'book.json'))
  const lcu = new Lcu()
  let win: BrowserWindow | null = null
  let profile: Profile | null = null
  let phase = 'None'
  let staticData: Promise<StaticData> | null = null
  let patch = ''
  let champions = new Map<number, string>()
  let championKeys = new Map<string, number>()
  let finishedGameId: number | null = null
  let advisor: Promise<Advisor> | null = null

  const getStatic = () => (staticData ??= loadStatic(cache).then((d) => {
    patch = d.version
    champions = new Map(d.champions.map((c) => [c.id, c.name]))
    championKeys = new Map(d.champions.map((c) => [c.key.toLowerCase(), c.id]))
    return d
  }).catch((e) => { staticData = null; throw e }))
  const opgg = new Opgg(cache, () => patch)
  const getAdvisor = () => (advisor ??= getStatic().then((d) => new Advisor(opgg, lcu, d))
    .catch((e) => { advisor = null; throw e }))

  const send = (channel: string, payload: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload) }
  const state = (): AppState => ({
    connected: lcu.connected, profile, phase, readyCheck: accept.state, draft: draft.state, runeStatus: draft.runeStatus, itemStatus: draft.itemStatus, spellStatus: draft.spellStatus, gameBuild, gameTeams, settings: settings.value,
    version: app.getVersion(), play: play.state, live: live.state, lpHistory: lp.points, finishedGameId, book: book.value
  })
  const push = () => send('state', state())

  const notify = (title: string, body: string) => {
    if (!settings.value.notifications || !win || win.isFocused() || !Notification.isSupported()) return
    const n = new Notification({ title, body })
    n.on('click', () => { if (win?.isMinimized()) win.restore(); win?.focus() })
    n.show()
  }
  const lp = new LpHistory(path.join(data, 'lp'))
  const scout = new Scout(lcu, toRank, () => send('scout', scout.state))
  const players = new Players(lcu, toRank)
  const seasons = new Seasons(players, opgg, () => profile)
  const lookup = (riotId: string) => {
    const [gameName, tagLine] = riotId.split('#')
    return lcu.get(`/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine)}`).then((r) => r?.puuid ?? '')
  }
  let gameBuild: Build | null = null
  let gameBuildKey = ''
  let gameTeams: TeamCompare | null = null
  let gameTeamsKey = ''
  /** In the game the roles are known for sure, so the build is worked out again against the real opponent. */
  const onLive = () => {
    const me = live.state?.players.find((p) => p.isMe)
    const opponent = me?.role ? live.state!.players.find((p) => !p.ally && p.role === me.role)?.championId ?? null : null
    const key = me?.championId ? [me.championId, me.role, opponent].join() : ''
    if (key !== gameBuildKey) {
      gameBuildKey = key
      gameBuild = null
      if (me && key) void getAdvisor().then((a) => a.build(me.championId, me.role, opponent, !me.role))
        .then((b) => { if (gameBuildKey === key) { gameBuild = b; push() } }).catch((e) => console.error('[game build]', e))
    }
    const side = (ally: boolean) => (live.state?.players ?? []).filter((p) => p.ally === ally).map((p) => ({ championId: p.championId, role: p.role }))
    // Without roles this is ARAM or another special mode, where lane statistics mean nothing.
    const teams = me?.role ? { a: side(true), e: side(false) } : null
    const teamsKey = teams ? JSON.stringify(teams) : ''
    if (teamsKey !== gameTeamsKey) {
      gameTeamsKey = teamsKey
      gameTeams = null
      if (teams) void getAdvisor().then((a) => a.compare(teams.a, teams.e))
        .then((t) => { if (gameTeamsKey === teamsKey) { gameTeams = t; push() } }).catch((e) => console.error('[teams]', e))
    }
    push()
  }
  const live = new LiveWatcher((key) => championKeys.get(key.toLowerCase()) ?? 0, onLive, lookup)
  const play = new Play(lcu, () => phase, push)
  const accept = new AutoAccept(lcu, () => settings.value, push)
  const matches = new Matches(lcu, path.join(data, 'matches'), () => send('matches', matches.state))
  const myRecords = () => {
    const records = matches.records()
    for (const m of profile?.masteries ?? []) {
      records.set(m.championId, { ...(records.get(m.championId) ?? { games: 0, wins: 0 }), points: m.points })
    }
    return records
  }
  const draft = new Draft({
    lcu, advisor: getAdvisor, settings: () => settings.value, myRecords,
    championName: (id) => champions.get(id) ?? '', changed: push
  })

  let gameBefore: number | null = null
  const afterGame = async (known: number | null) => {
    if (!lcu.connected) return
    await Promise.all([matches.refresh(), loadProfile().catch(() => {})])
    const newest = matches.newestId()
    if (!newest || newest === known || newest === finishedGameId || phase === 'InProgress') return
    finishedGameId = newest
    push()
    const m = matches.state.items[0]
    notify(m.remake ? tr('Римейк', 'Remake') : m.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss'), tr('Анализът на мача е готов.', 'Your match analysis is ready.'))
  }

  const setPhase = (next: string) => {
    const before = phase
    phase = next
    if (next === 'InProgress' && before !== next) gameBefore = matches.newestId()
    accept.onPhase(next)
    if (next !== 'Matchmaking' && next !== 'ReadyCheck') play.onSearch(null)
    live.setActive(next === 'InProgress')
    if (next === 'ReadyCheck' && before !== next) notify(tr('Намерен е мач', 'Match found'), settings.value.autoAccept ? tr('Ще го приема вместо теб.', 'I will accept it for you.') : tr('Приеми го, преди да изтече времето.', 'Accept it before the time runs out.'))
    if (['Matchmaking', 'ChampSelect', 'InProgress'].includes(next)) finishedGameId = null
    if (next === 'ChampSelect' && before !== 'ChampSelect' && settings.value.focusOnDraft && win) {
      if (win.isMinimized()) win.restore()
      win.moveTop()
      win.flashFrame(true)
    }
    // The finished game appears in the history a little after the end screen.
    if (['EndOfGame', 'Lobby', 'None'].includes(next) && ['InProgress', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'].includes(before)) {
      const known = gameBefore
      for (const delay of [3000, 12000, 30000]) setTimeout(() => void afterGame(known), delay)
    }
    push()
  }

  let lpOwner = ''
  const loadProfile = async () => {
    const me = await lcu.get('/lol-summoner/v1/current-summoner')
    const [ranked, region, mastery] = await Promise.all([
      lcu.get('/lol-ranked/v1/current-ranked-stats').catch(() => null),
      lcu.get('/riotclient/region-locale').catch(() => null),
      lcu.get<any[]>('/lol-champion-mastery/v1/local-player/champion-mastery').catch(() => [])
    ])
    profile = {
      puuid: me.puuid, gameName: me.gameName, tagLine: me.tagLine, level: me.summonerLevel, iconId: me.profileIconId, region: region?.region ?? '',
      solo: toRank(ranked?.queueMap?.RANKED_SOLO_5x5), flex: toRank(ranked?.queueMap?.RANKED_FLEX_SR),
      masteries: mastery.map((m) => ({ championId: m.championId, points: m.championPoints, level: m.championLevel }))
    }
    if (lpOwner !== me.puuid) { lp.open(me.puuid); lpOwner = me.puuid }
    lp.record(profile.solo)
    push()
  }

  lcu.on('connected', async () => {
    push()
    try {
      await loadProfile()
      void matches.open(profile!.puuid)
      const [p, check, session, lobby, search] = await Promise.all([
        lcu.get<string>('/lol-gameflow/v1/gameflow-phase').catch(() => 'None'),
        lcu.get('/lol-matchmaking/v1/ready-check').catch(() => null),
        lcu.get('/lol-champ-select/v1/session').catch(() => null),
        lcu.get('/lol-lobby/v2/lobby').catch(() => null),
        lcu.get('/lol-matchmaking/v1/search').catch(() => null)
      ])
      play.onLobby(lobby)
      setPhase(p)
      if (search) play.onSearch(search)
      accept.onReadyCheck(check)
      if (session) draft.onSession(session)
    } catch (e) { console.error('[start]', e) }
  })
  lcu.on('disconnected', () => { players.clear(); phase = 'None'; accept.reset(); draft.reset(); play.reset(); live.setActive(false); push() })
  lcu.on('phase', setPhase)
  lcu.on('readyCheck', (d) => accept.onReadyCheck(d))
  lcu.on('lobby', (d) => play.onLobby(d))
  lcu.on('search', (d) => play.onSearch(d))
  lcu.on('champSelect', (d) => draft.onSession(d))

  ipcMain.handle('state', state)
  ipcMain.handle('static', getStatic)
  ipcMain.handle('matches', () => matches.state)
  ipcMain.handle('matches:more', () => matches.loadMore())
  ipcMain.handle('scout', (_e, puuids: string[]) => { scout.request(puuids); return scout.state })
  ipcMain.handle('player:find', (_e, riotId: string) => players.find(String(riotId), profile?.region || 'EUNE'))
  ipcMain.handle('player', async (_e, puuid: string) => {
    const p = await players.profile(puuid)
    if (p.gameName) { book.visited({ puuid, name: p.gameName, tag: p.tagLine, iconId: p.iconId }); push() }
    return p
  })
  ipcMain.handle('player:pin', (_e, puuid: string, on: boolean) => { book.pin(puuid, on); push() })
  ipcMain.handle('note', (_e, id: number, text: string) => { book.note(id, text); push() })
  ipcMain.handle('player:season', (_e, puuid: string) => seasons.get(puuid))
  ipcMain.handle('player:games', (_e, puuid: string) => players.games(puuid))
  ipcMain.handle('player:match', (_e, id: number, puuid: string) => players.match(id, puuid))
  ipcMain.handle('explore', async (_e, q: ExploreQuery): Promise<ExploreResult> => {
    const a = await getAdvisor()
    const [suggestions, build] = await Promise.all([
      a.picks({ role: q.role, opponentId: q.opponentId, mine: myRecords(), unavailable: new Set(q.opponentId ? [q.opponentId] : []), pickable: null }),
      q.championId ? a.build(q.championId, q.role, q.opponentId, false) : null
    ])
    return { suggestions, build }
  })
  ipcMain.handle('counters', async (_e, id: number, role: Role | null) => (await getAdvisor()).counterInfo(id, role))
  ipcMain.handle('compare', async (_e, allies: TeamPick[], enemies: TeamPick[]) => (await getAdvisor()).compare(allies, enemies))
  ipcMain.handle('choose', (_e, id: number, kind: 'pick' | 'ban', lock: boolean) => draft.choose(id, kind, lock))
  ipcMain.handle('runes', (_e, build: Build, index: number) => draft.apply(build, index))
  ipcMain.handle('items', (_e, build: Build) => draft.applyItems(build))
  ipcMain.handle('spells', (_e, build: Build) => draft.chooseSpells(build))
  ipcMain.handle('settings', (_e, patch: Partial<Settings>) => { settings.update(patch); draft.settingsChanged(); accept.settingsChanged(); push() })
  ipcMain.handle('opponent', (_e, id: number | null) => draft.setOpponent(id))
  ipcMain.handle('accept:skip', () => accept.skip())

  ipcMain.handle('accept:now', () => accept.acceptNow())
  const attempt = (job: Promise<void>) => job.then(() => null, (e: Error) => e.message)
  ipcMain.handle('queue:start', (_e, queueId: number, positions: [Position, Position]) => {
    settings.update({ queueId, positions })
    push()
    return attempt(play.start(queueId, positions))
  })
  ipcMain.handle('queue:stop', () => attempt(play.stop()))
  ipcMain.handle('game:reconnect', () => attempt(play.reconnect()))

  const open = () => {
    win = new BrowserWindow({
      width: 1400, height: 880, minWidth: 1180, minHeight: 700, show: false, backgroundColor: '#07090f', title: 'Draftly',
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#C9CEDA', height: 58 },
      webPreferences: { preload: path.join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    win.once('ready-to-show', () => win?.show())
    win.on('focus', () => win?.flashFrame(false))
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
    else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus() })
  app.on('window-all-closed', () => { lcu.stop(); app.quit() })
  app.setAppUserModelId(APP_ID)
  if (app.isPackaged && !process.env.DRAFTLY_DATA) registerStartMenu()
  void getStatic().catch(() => {})
  open()
  lcu.start()
}

const APP_ID = 'app.draftly.desktop'
/** Windows shows notifications only for apps with a Start menu entry; without the installer nothing else creates it. */
function registerStartMenu(): void {
  const link = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Draftly.lnk')
  try {
    if (fs.existsSync(link) && shell.readShortcutLink(link).target === process.execPath) return
    shell.writeShortcutLink(link, { target: process.execPath, appUserModelId: APP_ID, description: 'Draftly' })
  } catch (e) { console.error('[start menu]', e) }
}

function toRank(q: any): RankInfo | null {
  if (!q?.tier || q.tier === 'NONE') return null
  return { queue: q.queueType, tier: q.tier, division: q.division === 'NA' ? '' : q.division, lp: q.leaguePoints, wins: q.wins, losses: q.losses }
}
