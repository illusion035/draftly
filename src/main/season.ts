import type { Profile, RankInfo, SeasonRecord, WinLoss } from '../shared/types'
import type { Opgg } from './opgg'
import type { Players } from './players'

const TTL_MS = 30 * 60_000

/**
 * Season wins and losses of one player. The client tells losses only for the user, so everyone
 * else is looked up on OP.GG by Riot ID: only when a profile is open or for the running game.
 * Kept in memory only.
 */
export class Seasons {
  private cache = new Map<string, { at: number; value: Promise<SeasonRecord | null> }>()

  constructor(private players: Pick<Players, 'profile'>, private opgg: Pick<Opgg, 'season'>, private own: () => Profile | null) {}

  get(puuid: string): Promise<SeasonRecord | null> {
    const own = this.own()
    if (!own) return Promise.resolve(null)
    if (own.puuid === puuid) return Promise.resolve({ solo: played(own.solo), flex: played(own.flex) })
    const old = this.cache.get(puuid)
    if (old && Date.now() - old.at < TTL_MS) return old.value
    const value = this.load(puuid, own.region).catch((e) => { console.error('[season]', e); this.cache.delete(puuid); return null })
    this.cache.set(puuid, { at: Date.now(), value })
    return value
  }

  private async load(puuid: string, region: string): Promise<SeasonRecord | null> {
    const p = await this.players.profile(puuid)
    if (!p.gameName || !p.tagLine || !region) return null
    if (!p.solo && !p.flex) return { solo: null, flex: null }
    const r = await this.opgg.season(p.gameName, p.tagLine, region)
    // More wins than the client knows of means OP.GG still holds an older season.
    const current = (x: WinLoss | null, now: RankInfo | null) => (x && now && x.wins <= now.wins ? played(x) : null)
    return { solo: current(r.solo, p.solo), flex: current(r.flex, p.flex) }
  }
}

const played = (r: WinLoss | null): WinLoss | null => (r && r.wins + r.losses > 0 ? { wins: r.wins, losses: r.losses } : null)
