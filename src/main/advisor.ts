import { tr } from '../shared/i18n'
import type { Build, BanSuggestion, BuildSet, Champion, CounterInfo, Role, RunePage, StaticData, Suggestion, TeamPick } from '../shared/types'
import { ROLES } from '../shared/types'
import { compareTeams, splitCounters, type ChampPower, type TeamCompare } from '../shared/team'
import { guessRoles, mainRole, rankRunes, shrink, suggestBans, suggestPicks, type CounterRow, type Meta, type MyRecord } from '../shared/draft-logic'
import type { Lcu } from './lcu'
import { opggName, type Opgg, type OpggGuide, type OpggRunes, type OpggSet } from './opgg'

const MIN_MATCHUP_GAMES = 100
const LCU_POSITION: Record<Role, string> = { top: 'top', jungle: 'jungle', mid: 'middle', adc: 'bottom', support: 'utility' }
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

const toPage = (r: OpggRunes): RunePage => ({
  primaryStyle: r.primary_page_id, subStyle: r.secondary_page_id,
  perks: [...r.primary_rune_ids, ...r.secondary_rune_ids, ...r.stat_mod_ids],
  games: r.play, winRate: r.play ? r.win / r.play : 0
})
/** The most played option; win rate on small item samples is noise. */
const toSet = (sets: OpggSet | OpggSet[] | undefined): BuildSet | null => {
  const s = [sets ?? []].flat().sort((a, b) => b.play - a.play)[0]
  return s?.play ? { ids: s.ids.map(Number), games: s.play, winRate: s.win / s.play } : null
}
const toSkills = (sets: OpggSet | OpggSet[] | undefined): string[] =>
  [sets ?? []].flat().sort((a, b) => b.play - a.play)[0]?.ids.map(String) ?? []

/** Turns raw statistics into pick, ban and rune advice. */
export class Advisor {
  private byId: Map<number, Champion>
  private byName: Map<string, Champion>
  private finished: Set<number>

  constructor(private opgg: Opgg, private lcu: Lcu, data: StaticData) {
    this.finished = new Set(data.finished)
    this.byId = new Map(data.champions.map((c) => [c.id, c]))
    this.byName = new Map(data.champions.flatMap((c) => [[normalize(c.name), c], [normalize(c.key), c]]))
  }

  private key(id: number): string {
    const c = this.byId.get(id)
    if (!c) throw new Error(tr(`Непознат шампион ${id}`, `Unknown champion ${id}`))
    return opggName(c.name)
  }

  async meta(): Promise<Meta> {
    const raw = await this.opgg.meta()
    return Object.fromEntries(ROLES.map((role) => [role, (raw[role] ?? []).flatMap((r) => {
      const c = this.byName.get(normalize(r.champion))
      return c && r.play ? [{ championId: c.id, games: r.play, wins: r.win, tier: r.tier }] : []
    })])) as Meta
  }

  /** Results of `championId` against everyone in the role. */
  private async counters(championId: number, role: Role, meta: Meta): Promise<CounterRow[]> {
    return (await this.general(championId, role, meta)).counters
  }

  /** Everything that does not depend on the opponent; always asked against the same champion, so it is cached once. */
  private async general(championId: number, role: Role, meta: Meta): Promise<{ counters: CounterRow[]; curve: ChampPower['curve'] }> {
    const other = meta[role].find((r) => r.championId !== championId)
    if (!other) return { counters: [], curve: [] }
    const guide = await this.opgg.guide(this.key(championId), this.key(other.championId), role)
    return {
      counters: guide.counters.map((c) => ({ championId: c.champion_id, games: c.play, wins: c.win })),
      curve: (guide.game_lengths ?? []).filter((g) => g.rate > 0).map((g) => ({ from: g.game_length, rate: g.rate }))
    }
  }

  private strength(championId: number, role: Role, meta: Meta): number {
    const r = meta[role].find((x) => x.championId === championId)
    return shrink(r?.wins ?? 0, r?.games ?? 0, 0.5, 500)
  }

  async counterInfo(championId: number, wanted: Role | null): Promise<CounterInfo> {
    const meta = await this.meta()
    const games = (role: Role) => meta[role].find((r) => r.championId === championId)?.games ?? 0
    const roles = ROLES.filter((r) => games(r)).sort((a, b) => games(b) - games(a))
    const role = wanted && roles.includes(wanted) ? wanted : mainRole(championId, meta)
    if (!role) return { championId, role: null, roles, winRate: null, hard: [], easy: [], curve: [] }
    const { counters, curve } = await this.general(championId, role, meta)
    const winRate = this.strength(championId, role, meta)
    return { championId, role, roles, winRate, curve, ...splitCounters(counters, winRate) }
  }

  private styles = new Map<number, Promise<Pick<ChampPower, 'damage' | 'style'>>>()
  /** Riot's description of a champion, read from the client on this computer. */
  private style(championId: number): Promise<Pick<ChampPower, 'damage' | 'style'>> {
    const known = this.styles.get(championId)
    if (known) return known
    const job = this.lcu.get(`/lol-game-data/assets/v1/champions/${championId}.json`).then((c) => {
      const kind = c?.tacticalInfo?.damageType, p = c?.playstyleInfo
      return {
        damage: kind === 'kMagic' ? 'ap' as const : kind === 'kPhysical' ? 'ad' as const : kind === 'kMixed' ? 'mixed' as const : null,
        style: p ? { damage: p.damage, durability: p.durability, cc: p.crowdControl, mobility: p.mobility } : null
      }
    }).catch(() => { this.styles.delete(championId); return { damage: null, style: null } })
    this.styles.set(championId, job)
    return job
  }

  async compare(allies: TeamPick[], enemies: TeamPick[]): Promise<TeamCompare> {
    const meta = await this.meta()
    const tables = new Map<number, CounterRow[]>()
    const load = async (list: TeamPick[]): Promise<ChampPower[]> => {
      const picks = list.filter((p) => this.byId.has(p.championId)).slice(0, 5)
      const distinct = new Set(picks.map((p) => p.role)).size === picks.length && picks.every((p) => p.role)
      const roles = distinct ? picks.map((p) => p.role!) : guessRoles(picks.map((p) => p.championId), meta)
      return Promise.all(picks.map(async ({ championId }, i) => {
        const role = roles[i]
        const [g, style] = await Promise.all([this.general(championId, role, meta).catch(() => ({ counters: [], curve: [] })), this.style(championId)])
        tables.set(championId, g.counters)
        return { championId, role, winRate: this.strength(championId, role, meta), curve: g.curve, ...style }
      }))
    }
    const [a, e] = await Promise.all([load(allies), load(enemies)])
    return compareTeams(a, e, (x, y) => {
      const direct = tables.get(x.championId)?.find((c) => c.championId === y.championId)
      if (direct?.games) return direct
      const reverse = tables.get(y.championId)?.find((c) => c.championId === x.championId)
      return reverse?.games ? { games: reverse.games, wins: reverse.games - reverse.wins } : null
    })
  }

  async picks(o: { role: Role; opponentId: number | null; mine: Map<number, MyRecord>; unavailable: Set<number>; pickable: Set<number> | null }): Promise<Suggestion[]> {
    const meta = await this.meta()
    const opponentCounters = o.opponentId ? await this.counters(o.opponentId, o.role, meta).catch(() => null) : null
    return suggestPicks({ ...o, meta: meta[o.role], opponentCounters })
  }

  async bans(championId: number, role: Role, unavailable: Set<number>): Promise<BanSuggestion[]> {
    const meta = await this.meta()
    return suggestBans(await this.counters(championId, role, meta), meta[role], new Set([...unavailable, championId]))
  }

  async build(championId: number, role: Role | null, opponentId: number | null, aram: boolean): Promise<Build> {
    const empty: Build = {
      championId, role, opponentId, source: 'general', runes: [], spells: null, starter: null, boots: null,
      core: null, bootOptions: [], later: [], laterVersus: false, skillOrder: [], tip: null, matchup: null
    }
    const me = this.key(championId)
    const lane = role ?? 'mid'
    const [guide, general] = await Promise.all([
      opponentId && opponentId !== championId && !aram
        ? this.opgg.guide(me, this.key(opponentId), lane).catch((): OpggGuide | null => null) : null,
      this.opgg.analysis(me, lane, aram).catch(() => null)
    ])
    const generalPages = rankRunes(general?.runes ? [toPage(general.runes)] : [])
    const build: Build = {
      ...empty, runes: generalPages,
      spells: toSet(general?.summoner_spells), starter: toSet(general?.starter_items), boots: toSet(general?.boots),
      core: toSet(general?.core_items), skillOrder: toSkills(general?.skill_masteries)
    }
    if (guide) {
      build.tip = guide.opponent_champion_tip || null
      const c = guide.counters.find((x) => x.champion_id === opponentId)
      if (c?.play) build.matchup = { games: c.play, winRate: c.win / c.play }
      const pages = guide.rune_pages.flatMap((p) => p.builds).map(toPage)
      if (pages.reduce((t, p) => t + p.games, 0) >= MIN_MATCHUP_GAMES) {
        build.source = 'matchup'
        build.runes = rankRunes(pages)
        const solid = (s: BuildSet | null) => (s && s.games >= 30 ? s : null)
        build.spells = solid(toSet(guide.summoner_spells)) ?? build.spells
        build.starter = solid(toSet(guide.starter_items)) ?? build.starter
        build.boots = solid(toSet(guide.boots)) ?? build.boots
        build.core = solid(toSet(guide.core_items)) ?? build.core
      }
    }
    const versus = guide ? this.laterItems(guide.last_items, build.core) : []
    build.laterVersus = versus.length >= 3
    build.later = build.laterVersus ? versus : this.laterItems([...(general?.fourth_items ?? []), ...(general?.fifth_items ?? []), ...(general?.last_items ?? [])], build.core, 1)
    // A second or third pair only when a real share of players buys it.
    const boots = build.source === 'matchup' ? [...(guide?.boots ?? [])].sort((a, b) => b.play - a.play) : []
    const total = boots.reduce((t, b) => t + b.play, 0)
    build.bootOptions = [...new Set([...(build.boots?.ids ?? []), ...boots.filter((b) => b.play >= 30 && b.play / total >= 0.05).flatMap((b) => b.ids.map(Number))])].slice(0, 3)
    if (!build.runes.length) {
      build.runes = await this.clientRunes(championId, role, aram)
      build.source = 'client'
    }
    return build
  }

  /** Finished items players really end up with, without the core, boots, components and support quest items. */
  private laterItems(sets: OpggSet[], core: BuildSet | null, minGames = 30): number[] {
    const games = new Map<number, number>()
    for (const s of sets) for (const id of s.ids.map(Number)) if (this.finished.has(id) && !core?.ids.includes(id)) games.set(id, (games.get(id) ?? 0) + s.play)
    return [...games].filter(([, n]) => n >= minGames).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id)
  }

  /** Riot's own presets, used when there are no statistics. */
  private async clientRunes(championId: number, role: Role | null, aram: boolean): Promise<RunePage[]> {
    const position = aram || !role ? 'none' : LCU_POSITION[role]
    const list = await this.lcu.get<any[]>(`/lol-perks/v1/recommended-pages/champion/${championId}/position/${position}/map/${aram ? 12 : 11}`).catch(() => [])
    return list.map((p) => ({
      primaryStyle: p.primaryPerkStyleId, subStyle: p.secondaryPerkStyleId, perks: p.perks.map((x: any) => x.id), games: 0, winRate: 0
    })).filter((p) => p.perks.length === 9)
  }
}
