import https from 'node:https'
import http from 'node:http'
import type { LiveEvent, LiveGame, LivePlayer, Role } from '../shared/types'

const POLL_MS = 2000
const ROLE: Record<string, Role> = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'adc', UTILITY: 'support' }
const KIND: Record<string, LiveEvent['kind']> = {
  ChampionKill: 'kill', TurretKilled: 'tower', DragonKill: 'dragon', BaronKill: 'baron', HeraldKill: 'herald', InhibKilled: 'inhibitor'
}

/** Riot ID of a player, or null for bots and for players who hide their name (shown as their champion). */
export function publicId(p: any): string | null {
  const [name, tag] = String(p.riotId ?? '').split('#')
  return !p.isBot && name && tag && name !== p.championName ? `${name}#${tag}` : null
}

/** Converts Riot's Live Client Data into what the scoreboard shows. Player names are left out on purpose. */
export function readLive(raw: any, championId: (key: string) => number, now = Date.now(), puuids?: Map<string, string>): LiveGame | null {
  const all: any[] = raw?.allPlayers ?? []
  const active = raw?.activePlayer
  const names = (p: any) => [p.riotId, p.summonerName, p.riotIdGameName].filter(Boolean) as string[]
  const me = active ? all.find((p) => names(p).some((n) => names(active).includes(n))) : undefined
  if (!me) return null
  const champion = (p: any) => championId(String(p.rawChampionName ?? '').split('_').pop() ?? '')
  const players: LivePlayer[] = all.map((p) => ({
    puuid: puuids?.get(publicId(p) ?? '') ?? '', championId: champion(p), ally: p.team === me.team, isMe: p === me, role: ROLE[p.position] ?? null, level: p.level,
    kills: p.scores.kills, deaths: p.scores.deaths, assists: p.scores.assists, cs: p.scores.creepScore,
    items: (p.items ?? []).map((i: any) => i.itemID), respawnAt: p.isDead && p.respawnTimer > 0 ? Math.round((now + p.respawnTimer * 1000) / 1000) * 1000 : null
  }))
  const byName = new Map(all.flatMap((p) => names(p).map((n) => [n, p] as const)))
  const events = (raw.events?.Events ?? []).flatMap((e: any): LiveEvent[] => {
    const kind = KIND[e.EventName]
    if (!kind) return []
    const killer = byName.get(e.KillerName)
    const victim = byName.get(e.VictimName)
    // Minions and turrets can get the last hit; then the building or victim tells which side lost.
    const lost = victim?.team ?? sideOf(e.TurretKilled ?? e.InhibKilled ?? '')
    const team = killer?.team ?? (lost === 'ORDER' ? 'CHAOS' : lost === 'CHAOS' ? 'ORDER' : null)
    return team ? [{ at: e.EventTime, ally: team === me.team, kind, killer: killer ? champion(killer) : 0, victim: victim ? champion(victim) : 0 }] : []
  })
  return { startedAt: Math.round((now - raw.gameData.gameTime * 1000) / 1000) * 1000, players, events }
}

const sideOf = (building: string) => (/_T(1|100|Order)_/i.test(building) ? 'ORDER' : /_T(2|200|Chaos)_/i.test(building) ? 'CHAOS' : null)

/** Polls the running game, only while the client says a game is in progress. */
export class LiveWatcher {
  state: LiveGame | null = null
  private timer: NodeJS.Timeout | null = null
  private running = false

  private puuids = new Map<string, string>()

  constructor(private championId: (key: string) => number, private changed: () => void, private lookup: (riotId: string) => Promise<string>) {}

  private async identify(raw: any): Promise<void> {
    const missing = (raw?.allPlayers ?? []).map(publicId).filter((id: string | null): id is string => !!id && !this.puuids.has(id))
    await Promise.all(missing.map(async (id: string) => this.puuids.set(id, await this.lookup(id).catch(() => ''))))
  }

  setActive(active: boolean): void {
    if (active === this.running) return
    this.running = active
    if (active) this.puuids.clear()
    if (active) return void this.tick()
    if (this.timer) clearTimeout(this.timer)
    if (this.state) { this.state = null; this.changed() }
  }

  private async tick(): Promise<void> {
    try {
      const raw = await fetchLive()
      await this.identify(raw)
      const next = readLive(raw, this.championId, Date.now(), this.puuids)
      if (this.running && next) {
        // Poll jitter must not make the game clock jump.
        if (this.state && Math.abs(this.state.startedAt - next.startedAt) < 3000) next.startedAt = this.state.startedAt
        if (JSON.stringify(next) !== JSON.stringify(this.state)) { this.state = next; this.changed() }
      }
    } catch { /* still on the loading screen */ }
    if (this.running) this.timer = setTimeout(() => void this.tick(), POLL_MS)
  }
}

function fetchLive(): Promise<any> {
  // The game's certificate is self-signed; this address never leaves the computer.
  const base = process.env.DRAFTLY_LIVE_URL ?? 'https://127.0.0.1:2999'
  return new Promise((resolve, reject) => {
    const req = (base.startsWith('https') ? https : http).get(`${base}/liveclientdata/allgamedata`, { rejectUnauthorized: false, timeout: 1500 }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) throw new Error(String(res.statusCode))
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch (e) { reject(e) }
      })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}
