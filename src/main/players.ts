import { tr } from '../shared/i18n'
import { analyzeMatch, guessRole, REMAKE_SECONDS } from '../shared/analysis'
import { parseRiotId } from '../shared/player'
import type { MatchAnalysis, PlayerGame, PlayerProfile, PlayerRank, RankInfo } from '../shared/types'
import type { Lcu } from './lcu'

const TTL_MS = 5 * 60_000
/** The client keeps the first answer for a player, so the whole history is asked for at once. */
const HISTORY = 100
const isPuuid = (p: unknown): p is string => typeof p === 'string' && /^[\w-]{20,100}$/.test(p)

/** Looks up other players through the client, only when the user opens one. Nothing is kept on disk. */
export class Players {
  private cache = new Map<string, { at: number; value: Promise<any> }>()

  constructor(private lcu: Lcu, private toRank: (q: any) => RankInfo | null) {}

  async find(text: string, defaultTag: string): Promise<{ puuid: string } | { error: string }> {
    const id = parseRiotId(text, defaultTag)
    if (!id) return { error: tr('Напиши името така: Име#TAG', 'Type the name like this: Name#TAG') }
    try {
      const r = await this.lcu.get(`/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(id.gameName)}&tagLine=${encodeURIComponent(id.tagLine)}`)
      if (isPuuid(r?.puuid)) return { puuid: r.puuid }
    } catch (e) {
      if (!this.lcu.connected) return { error: tr('Отвори League клиента.', 'Open the League client.') }
      console.error('[players]', e)
    }
    return { error: tr(`Няма играч ${id.gameName}#${id.tagLine}.`, `No player ${id.gameName}#${id.tagLine}.`) }
  }

  profile(puuid: string): Promise<PlayerProfile> {
    return this.once('p' + puuid, puuid, async () => {
      const [s, ranked, mastery] = await Promise.all([
        this.lcu.get(`/lol-summoner/v2/summoners/puuid/${puuid}`),
        this.lcu.get(`/lol-ranked/v1/ranked-stats/${puuid}`).catch(() => null),
        this.lcu.get<any[]>(`/lol-champion-mastery/v1/${puuid}/champion-mastery`).catch(() => [])
      ])
      const rank = (q: any): PlayerRank | null => {
        const r = this.toRank(q)
        const past = (tier: string, division: string) => (tier && tier !== 'NONE' ? { tier, division: division === 'NA' ? '' : division } : null)
        return r && { ...r, peak: past(q.highestTier, q.highestDivision), lastSeason: past(q.previousSeasonEndTier, q.previousSeasonEndDivision) }
      }
      return {
        puuid, gameName: s.gameName || s.displayName || '', tagLine: s.tagLine ?? '', level: s.summonerLevel, iconId: s.profileIconId, hidden: s.privacy === 'PRIVATE',
        solo: rank(ranked?.queueMap?.RANKED_SOLO_5x5), flex: rank(ranked?.queueMap?.RANKED_FLEX_SR),
        masteries: (Array.isArray(mastery) ? mastery : []).slice(0, 6).map((m) => ({ championId: m.championId, points: m.championPoints, level: m.championLevel }))
      }
    })
  }

  games(puuid: string): Promise<PlayerGame[]> {
    return this.once('g' + puuid, puuid, async () => {
      // The player's own choice in the client.
      if ((await this.profile(puuid)).hidden) return []
      const h = await this.lcu.get(`/lol-match-history/v1/products/lol/${puuid}/matches?begIndex=0&endIndex=${HISTORY - 1}`, 45_000)
      return ((h.games?.games ?? []) as any[]).flatMap((g) => (g.participants?.[0]?.stats ? [toGame(g)] : [])).sort((a, b) => b.createdAt - a.createdAt)
    })
  }

  match(gameId: number, puuid: string): Promise<MatchAnalysis> {
    return this.once(`m${gameId}-${puuid}`, puuid, async () => {
      const m = Number.isSafeInteger(gameId) ? await loadMatch(this.lcu, gameId, puuid) : null
      if (!m) throw new Error('no such game')
      return m.result
    })
  }

  clear(): void { this.cache.clear() }

  private once<T>(key: string, puuid: string, load: () => Promise<T>): Promise<T> {
    if (!isPuuid(puuid)) return Promise.reject(new Error('bad player id'))
    const now = Date.now()
    for (const [k, c] of this.cache) if (now - c.at > TTL_MS) this.cache.delete(k)
    const old = this.cache.get(key)
    if (old) return old.value
    const value = load()
    this.cache.set(key, { at: now, value })
    value.catch(() => { if (this.cache.get(key)?.value === value) this.cache.delete(key) })
    return value
  }
}

/** One finished game seen by this player. `complete` is false when the minute-by-minute data was missing. */
export async function loadMatch(lcu: Lcu, gameId: number, puuid: string): Promise<{ result: MatchAnalysis; complete: boolean } | null> {
  const [game, timeline] = await Promise.all([
    lcu.get(`/lol-match-history/v1/games/${gameId}`),
    lcu.get(`/lol-match-history/v1/game-timelines/${gameId}`).catch(() => null)
  ])
  const result = analyzeMatch(game, timeline, puuid)
  return result && { result, complete: !!timeline }
}

/** Histories hold only this player's own line of each game. */
export function toGame(g: any): PlayerGame {
  const p = g.participants[0], s = p.stats
  return {
    gameId: g.gameId, queueId: g.queueId, mapId: g.mapId, createdAt: g.gameCreation, duration: g.gameDuration, remake: g.gameDuration < REMAKE_SECONDS,
    championId: p.championId, role: g.mapId === 11 ? guessRole(p) : null, win: !!s.win, level: s.champLevel, kills: s.kills, deaths: s.deaths, assists: s.assists,
    cs: (s.totalMinionsKilled ?? 0) + (s.neutralMinionsKilled ?? 0), damage: s.totalDamageDealtToChampions ?? 0, vision: s.visionScore ?? 0,
    items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6].map((x) => x ?? 0), spells: [p.spell1Id, p.spell2Id], keystone: s.perk0 ?? 0, subStyle: s.perkSubStyle ?? 0
  }
}
