import { tr } from '../shared/i18n'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { Role, SeasonRecord, WinLoss } from '../shared/types'

const ENDPOINT = 'https://mcp-api.op.gg/mcp'
const TTL_MS = 12 * 60 * 60 * 1000

export interface OpggRunes {
  primary_page_id: number; primary_rune_ids: number[]
  secondary_page_id: number; secondary_rune_ids: number[]
  stat_mod_ids: number[]; play: number; win: number; pick_rate: number
}
export interface OpggSet { ids: any[]; play: number; win: number }
export interface OpggMeta { champion: string; play: number; win: number; pick_rate: number; role_rate: number; tier: number }
export interface OpggGuide {
  core_items: OpggSet[]; boots: OpggSet[]; starter_items: OpggSet[]; summoner_spells: OpggSet[]
  skill_masteries: OpggSet[]
  last_items: OpggSet[]
  rune_pages: { builds: OpggRunes[] }[]
  runes: OpggRunes[]
  /** wins are from my champion's side */
  counters: { champion_id: number; play: number; win: number }[]
  game_lengths: { game_length: number; rate: number }[]
  opponent_champion_tip?: string
}
export interface OpggAnalysis {
  runes?: OpggRunes; summoner_spells?: OpggSet; core_items?: OpggSet; boots?: OpggSet
  starter_items?: OpggSet; skill_masteries?: OpggSet
  last_items?: OpggSet[]; fourth_items?: OpggSet[]; fifth_items?: OpggSet[]
}

/**
 * OP.GG answers some calls in a compact form: `class Name: a,b` headers followed by
 * one nested constructor expression. This turns it back into plain objects.
 */
export function parseCompact(text: string): any {
  const fields = new Map<string, string[]>()
  const lines = text.split('\n')
  let i = 0
  for (; i < lines.length; i++) {
    const m = lines[i].match(/^class (\w+): ?(.*)$/)
    if (m) fields.set(m[1], m[2].split(',').filter(Boolean))
    else if (lines[i].trim()) break
  }
  const src = lines.slice(i).join('\n')
  let p = 0
  const ws = () => { while (/\s/.test(src[p] ?? '')) p++ }
  const list = (end: string): any[] => {
    const out: any[] = []
    p++; ws()
    while (src[p] !== end) {
      if (p >= src.length) throw new Error('OP.GG: unexpected end of data')
      out.push(value()); ws()
      if (src[p] === ',') { p++; ws() }
    }
    p++
    return out
  }
  const value = (): any => {
    ws()
    if (src[p] === '[') return list(']')
    if (src[p] === '"') {
      const start = p++
      while (p < src.length && src[p] !== '"') p += src[p] === '\\' ? 2 : 1
      return JSON.parse(src.slice(start, ++p))
    }
    const token = /^[\w.+-]+/.exec(src.slice(p, p + 80))?.[0]
    if (!token) throw new Error(`OP.GG: unexpected "${src[p]}"`)
    p += token.length
    if (src[p] === '(') {
      const names = fields.get(token) ?? []
      const args = list(')')
      return Object.fromEntries(args.map((a, n) => [names[n] ?? `_${n}`, a]))
    }
    if (/^(null|none)$/i.test(token)) return null
    if (/^(true|false)$/i.test(token)) return token.toLowerCase() === 'true'
    return Number(token)
  }
  return value()
}

const SETS = ['summoner_spells', 'core_items', 'boots', 'starter_items', 'skill_masteries']
  .map((k) => `data.${k}.{ids[],play,win,pick_rate}`)
const LATER = ['last_items', 'fourth_items', 'fifth_items'].map((k) => `data.${k}[].{ids[],play,win,pick_rate}`)
const RUNES = 'data.runes.{play,win,pick_rate,primary_page_id,primary_rune_ids[],secondary_page_id,secondary_rune_ids[],stat_mod_ids[]}'

/** The spelling OP.GG accepts: "Lee Sin" is LEE_SIN, "Kha'Zix" is KHAZIX, "Nunu & Willump" is NUNU. */
export const opggName = (name: string) =>
  name.replace(/ & .*| Glasc$/, '').toUpperCase().replace(/['.]/g, '').replace(/\s+/g, '_')

export class Opgg {
  private memory = new Map<string, { at: number; value: Promise<any> }>()
  constructor(private cacheDir: string, private patch: () => string) {}

  private running = 0
  private waiting: (() => void)[] = []
  /** A full comparison needs ten answers; four at a time is polite to the server. */
  private async call(tool: string, args: Record<string, unknown>): Promise<any> {
    if (this.running >= 4) await new Promise<void>((r) => this.waiting.push(r))
    else this.running++
    try { return await this.ask(tool, args) } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  private async ask(tool: string, args: Record<string, unknown>): Promise<any> {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(15000)
    })
    if (!res.ok) throw new Error(tr(`OP.GG върна ${res.status}`, `OP.GG returned ${res.status}`))
    const raw = await res.text()
    const envelope = JSON.parse(raw.startsWith('{') ? raw : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    const text: string = envelope.result?.content?.[0]?.text ?? ''
    if (envelope.error || envelope.result?.isError || !text) {
      throw new Error(envelope.error?.message ?? text.slice(0, 200) ?? tr('OP.GG: празен отговор', 'OP.GG: empty response'))
    }
    return text.startsWith('{') ? JSON.parse(text) : parseCompact(text)
  }

  private cached(key: string, load: () => Promise<any>): Promise<any> {
    const full = `${this.patch()}_${key}`
    const hit = this.memory.get(full)
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value
    const file = path.join(this.cacheDir, `${full}.json`)
    const value = (async () => {
      try {
        const stat = await fs.stat(file)
        if (Date.now() - stat.mtimeMs < TTL_MS) return JSON.parse(await fs.readFile(file, 'utf8'))
      } catch { /* not cached yet */ }
      const fresh = await load()
      await fs.mkdir(this.cacheDir, { recursive: true })
      await fs.writeFile(file, JSON.stringify(fresh))
      return fresh
    })()
    this.memory.set(full, { at: Date.now(), value })
    value.catch(() => this.memory.delete(full))
    return value
  }

  meta(): Promise<Record<Role, OpggMeta[]>> {
    return this.cached('meta', async () => {
      const roles: Role[] = ['top', 'jungle', 'mid', 'adc', 'support']
      const r = await this.call('lol_list_lane_meta_champions', {
        position: 'all',
        desired_output_fields: roles.map((x) => `data.positions.${x}[].{champion,play,win,pick_rate,role_rate,tier}`)
      })
      return r.data.positions
    })
  }

  /** Season record of a player. Not kept on disk, unlike the champion data. */
  async season(gameName: string, tagLine: string, region: string): Promise<SeasonRecord> {
    const r = await this.call('lol_get_summoner_profile', {
      game_name: gameName, tag_line: tagLine, region, desired_output_fields: ['data.summoner.league_stats[].{game_type,win,lose}']
    })
    const of = (type: string): WinLoss | null => {
      const x = r.data?.summoner?.league_stats?.find((l: any) => l.game_type === type)
      return typeof x?.win === 'number' && typeof x?.lose === 'number' ? { wins: x.win, losses: x.lose } : null
    }
    return { solo: of('SOLORANKED'), flex: of('FLEXRANKED') }
  }

  guide(champion: string, opponent: string, role: Role): Promise<OpggGuide> {
    return this.cached(`guide3_${role}_${champion}_${opponent}`, async () => {
      const { data } = await this.call('lol_get_lane_matchup_guide', {
        position: role, my_champion: champion, opponent_champion: opponent
      })
      const pick = ['core_items', 'boots', 'starter_items', 'summoner_spells', 'skill_masteries', 'last_items', 'rune_pages', 'runes', 'counters', 'game_lengths', 'opponent_champion_tip']
      return Object.fromEntries(pick.map((k) => [k, data?.[k] ?? (k === 'opponent_champion_tip' ? undefined : [])]))
    })
  }

  analysis(champion: string, role: Role, aram: boolean): Promise<OpggAnalysis> {
    return this.cached(`${aram ? 'aram2' : role + '2'}_${champion}`, async () => {
      const r = await this.call('lol_get_champion_analysis', {
        game_mode: aram ? 'aram' : 'ranked', champion, position: role,
        desired_output_fields: [RUNES, ...SETS, ...LATER]
      })
      return r.data
    })
  }
}
