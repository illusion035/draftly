// A stand-in for the League client: same lockfile, HTTP and WebSocket protocol, no real account involved.
import fs from 'node:fs'
import http from 'node:http'
import { WebSocketServer } from 'ws'

export async function startMock(lockfile, { fallback } = {}) {
  const state = { phase: 'None', readyCheck: null, session: null, pages: [], canAdd: true, accepted: 0, writes: [], nextId: 100, itemSets: { accountId: 5, timestamp: 1, itemSets: [] }, eventsOff: false, spellsIgnored: false, unavailable: [], acceptFails: 0, lobby: null, search: null, searchError: null, blockedBy: null }
  const makeLobby = (queueId) => ({
    get canStartActivity() { return !state.blockedBy },
    get restrictions() { return state.blockedBy ? [{ restrictionCode: state.blockedBy }] : [] },
    members: [{ ready: true }],
    gameConfig: { queueId, showPositionSelector: queueId !== 450 }, localMember: { isLeader: true, firstPositionPreference: 'UNSELECTED', secondPositionPreference: 'UNSELECTED' }
  })
  const auth = 'Basic ' + Buffer.from('riot:secret').toString('base64')
  const routes = {
    'GET /lol-summoner/v1/current-summoner': () => ({ puuid: 'me', summonerId: 77, gameName: 'Test', tagLine: 'EUNE', summonerLevel: 100, profileIconId: 1 }),
    'GET /lol-gameflow/v1/gameflow-phase': () => state.phase,
    'GET /lol-matchmaking/v1/ready-check': () => state.readyCheck,
    'GET /lol-champ-select/v1/session': () => state.session,
    'GET /lol-champ-select/v1/pickable-champion-ids': () => [],
    'GET /lol-perks/v1/pages': () => state.pages,
    'GET /lol-perks/v1/inventory': () => ({ canAddCustomPage: state.canAdd }),
    'GET /lol-perks/v1/currentpage': () => state.pages.find((p) => p.current) ?? null,
    'GET /lol-lobby/v2/lobby': () => state.lobby,
    'GET /lol-matchmaking/v1/search': () => state.search,
    'GET /lol-lobby/v2/lobby/matchmaking/search-state': () => state.searchError ?? { searchState: 'Searching', errors: [] },
    'POST /lol-lobby/v2/lobby': ({ queueId }) => { state.lobby = makeLobby(queueId); push('lobby'); return state.lobby },
    'PUT /lol-lobby/v2/lobby/members/localMember/position-preferences': (b) => {
      Object.assign(state.lobby.localMember, { firstPositionPreference: b.firstPreference, secondPositionPreference: b.secondPreference }); push('lobby'); return {}
    },
    'POST /lol-lobby/v2/lobby/matchmaking/search': () => {
      if (state.searchError) return {}
      state.search = { isCurrentlyInQueue: true, timeInQueue: 0, estimatedQueueTime: 95, errors: [] }; push('search')
      state.phase = 'Matchmaking'; push('phase'); return {}
    },
    'DELETE /lol-lobby/v2/lobby/matchmaking/search': () => { state.search = null; push('search'); state.phase = 'Lobby'; push('phase'); return {} },
    'GET /lol-item-sets/v1/item-sets/77/sets': () => state.itemSets,
    'PUT /lol-item-sets/v1/item-sets/77/sets': (b) => { state.itemSets = b; return {} },
    'POST /lol-lobby-team-builder/v1/ready-check/accept': () => routes['POST /lol-matchmaking/v1/ready-check/accept'](),
    'POST /lol-matchmaking/v1/ready-check/accept': () => {
      if (state.acceptFails-- > 0) return undefined
      state.accepted++; state.readyCheck = { ...state.readyCheck, playerResponse: 'Accepted' }; push('readyCheck'); return {} },
    'POST /lol-perks/v1/pages': (body) => {
      state.pages.forEach((p) => { p.current = false })
      const page = { id: state.nextId++, isDeletable: true, ...body }
      state.pages.push(page)
      return page
    }
  }
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data ?? null)) }
    if (req.headers.authorization !== auth) return reply(401, { message: 'unauthorized' })
    if (req.method !== 'GET') state.writes.push(`${req.method} ${req.url}`)
    const del = req.method === 'DELETE' && req.url.match(/^\/lol-perks\/v1\/pages\/(\d+)$/)
    if (del) { state.pages = state.pages.filter((p) => p.id !== Number(del[1])); return reply(204) }
    if (req.url === '/lol-champ-select/v1/session/my-selection' && state.session) {
      const s = structuredClone(state.session), me = s.myTeam.find((p) => p.cellId === s.localPlayerCellId)
      if (req.method === 'GET') return reply(200, me)
      if (!state.spellsIgnored) { Object.assign(me, JSON.parse(raw)); state.session = s; push('session') }
      return reply(204)
    }
    const act = req.url.match(/^\/lol-champ-select\/v1\/session\/actions\/(\d+)(\/complete)?$/)
    if (act && state.session) {
      const s = structuredClone(state.session)
      const a = s.actions.flat().find((x) => x.id === Number(act[1]))
      if (!a || a.completed) return reply(500, { message: 'refused' })
      // The real client answers 204 to this one and does nothing.
      if (act[2]) return reply(204)
      {
        const { championId, completed } = JSON.parse(raw)
        if (completed && !a.isInProgress) return reply(500, { message: 'refused' })
        // The real client answers 204 even when it silently ignores the champion.
        if (!state.unavailable.includes(championId)) {
          a.championId = championId
          const me = s.myTeam.find((p) => p.cellId === a.actorCellId)
          if (a.type === 'pick' && a.isInProgress) me.championId = championId
          else if (a.type === 'pick') me.championPickIntent = championId
          if (completed) { a.completed = true; a.isInProgress = false }
        }
      }
      state.session = s; push('session'); return reply(204)
    }
    if (fallback && req.method === 'GET' && !/champ-select|matchmaking|item-sets|lobby|gameflow|perks\/v1\/(pages|inventory|currentpage)/.test(req.url)) {
      const r = await fallback(req.url)
      return reply(r.s || 500, r.j)
    }
    const data = routes[`${req.method} ${req.url.replace(/item-sets\/\d+\//, "item-sets/77/")}`]?.(raw ? JSON.parse(raw) : undefined)
    return data === undefined || data === null ? reply(404, { message: 'not found' }) : reply(200, data)
  })
  const wss = new WebSocketServer({ server })
  const URIS = { phase: '/lol-gameflow/v1/gameflow-phase', readyCheck: '/lol-matchmaking/v1/ready-check', session: '/lol-champ-select/v1/session', lobby: '/lol-lobby/v2/lobby', search: '/lol-matchmaking/v1/search' }
  const push = (key) => {
    if (state.eventsOff) return
    const msg = JSON.stringify([8, 'OnJsonApiEvent', { uri: URIS[key], eventType: state[key] === null ? 'Delete' : 'Update', data: state[key] }])
    wss.clients.forEach((c) => c.send(msg))
  }
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  fs.writeFileSync(lockfile, `LeagueClient:1:${server.address().port}:secret:http`)
  return {
    state,
    set(key, value) { state[key] = value; push(key) },
    stop() { wss.clients.forEach((c) => c.terminate()); wss.close(); server.closeAllConnections(); server.close(); fs.rmSync(lockfile, { force: true }) }
  }
}

/** Champion select session where "me" is cell 0. picks: { cellId: [championId, done] } */
export function makeSession({ position = 'middle', picks = {}, bans = [], bench = false } = {}) {
  const positions = ['middle', 'top', 'jungle', 'bottom', 'utility']
  if (position !== 'middle') { positions[positions.indexOf(position)] = 'middle'; positions[0] = position }
  const player = (cellId, assignedPosition) => ({ cellId, championId: picks[cellId]?.[0] ?? 0, championPickIntent: 0, spell1Id: 7, spell2Id: 4, assignedPosition })
  return {
    localPlayerCellId: 0, benchEnabled: bench, timer: { phase: 'BAN_PICK' },
    myTeam: positions.map((p, i) => player(i, p)), theirTeam: [5, 6, 7, 8, 9].map((i) => player(i, '')),
    bans: { myTeamBans: bans, theirTeamBans: [] },
    actions: [Array.from({ length: 10 }, (_, i) => ({ id: i + 10, isInProgress: false, type: 'pick', actorCellId: i, championId: picks[i]?.[0] ?? 0, completed: !!picks[i]?.[1] }))]
  }
}
