import type { PlayerFacts, RankInfo, ScoutState } from '../shared/types'
import type { Lcu } from './lcu'

const TTL_MS = 60 * 60_000
const SR_QUEUES = new Set([400, 420, 430, 440, 480, 490, 700])

/**
 * Collects public facts about players of a game that has started or ended. Never used in champion
 * select, where the client hides names. Histories come back about one per two seconds, whatever we
 * do, so they are read one at a time, youngest accounts first.
 */
export class Scout {
  state: ScoutState = {}
  private at = new Map<string, number>()
  private wanted: string[] = []
  private working = false

  constructor(private lcu: Lcu, private toRank: (q: any) => RankInfo | null, private changed: () => void) {}

  /** Replaces the waiting list: only the game on screen matters. */
  request(puuids: string[]): void {
    this.wanted = [...new Set(puuids)].filter((p) => /^[\w-]{20,100}$/.test(p) && !this.fresh(p))
    if (!this.working) void this.work()
  }

  private fresh(p: string): boolean { return !!this.state[p]?.games && Date.now() - (this.at.get(p) ?? 0) < TTL_MS }

  private async work(): Promise<void> {
    this.working = true
    try {
      while (this.wanted.length) {
        const basic = this.wanted.filter((p) => !this.state[p])
        if (basic.length) await Promise.all(basic.map((p) => this.basics(p)))
        const next = this.wanted.sort((a, b) => (this.state[a]?.level ?? 1e9) - (this.state[b]?.level ?? 1e9)).shift()
        if (next && this.state[next]) await this.history(next)
      }
    } finally { this.working = false }
  }

  private async basics(p: string): Promise<void> {
    try {
      const [s, r] = await Promise.all([
        this.lcu.get(`/lol-summoner/v2/summoners/puuid/${p}`),
        this.lcu.get(`/lol-ranked/v1/ranked-stats/${p}`).catch(() => null)
      ])
      this.put(p, { level: s.summonerLevel, rank: this.toRank(r?.queueMap?.RANKED_SOLO_5x5), games: null })
    } catch { this.wanted = this.wanted.filter((x) => x !== p) }
  }

  private async history(p: string): Promise<void> {
    let games: PlayerFacts['games'] = []
    try {
      const h = await this.lcu.get(`/lol-match-history/v1/products/lol/${p}/matches?begIndex=0&endIndex=19`, 45_000)
      games = (h.games?.games ?? []).filter((g: any) => SR_QUEUES.has(g.queueId) && g.gameDuration > 300).map((g: any) => {
        const x = g.participants[0]
        return { championId: x.championId, win: !!x.stats.win, kills: x.stats.kills, deaths: x.stats.deaths, assists: x.stats.assists }
      })
      this.at.set(p, Date.now())
    } catch (e) { console.error('[scout]', e) }
    this.put(p, { ...this.state[p], games })
  }

  private put(p: string, f: PlayerFacts): void { this.state = { ...this.state, [p]: f }; this.changed() }
}
