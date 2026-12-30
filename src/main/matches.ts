import { tr } from '../shared/i18n'
import fs from 'node:fs/promises'
import path from 'node:path'
import { ANALYSIS_VERSION } from '../shared/analysis'
import { findDeaths } from '../shared/deaths'
import type { MyRecord } from '../shared/draft-logic'
import type { MatchAnalysis, MatchesState } from '../shared/types'
import type { Lcu } from './lcu'
import { loadMatch } from './players'

const PAGE = 20
const HISTORY = 100
const PARALLEL = 4

/** Loads match history from the client, analyses it once and keeps the result on disk. */
export class Matches {
  state: MatchesState = { items: [], loading: false, error: null, exhausted: false }
  private puuid = ''
  /** known games, newest first; the client repeats its first answer whatever range is asked, so pages are cut here */
  private ids: number[] = []
  private unusable = new Set<number>()
  private noTimeline = new Set<number>()
  private queue: Promise<void> = Promise.resolve()

  constructor(private lcu: Lcu, private cacheDir: string, private changed: () => void) {}

  open(puuid: string): Promise<void> {
    if (puuid !== this.puuid) {
      this.puuid = puuid
      this.ids = []
      this.unusable.clear()
      this.state = { items: [], loading: false, error: null, exhausted: false }
    }
    return this.refresh()
  }

  refresh(): Promise<void> { return this.enqueue(false) }
  newestId(): number | null { return this.state.items[0]?.gameId ?? null }
  loadMore(): Promise<void> { return this.enqueue(true) }

  private enqueue(more: boolean): Promise<void> {
    this.queue = this.queue.then(() => this.load(more))
    return this.queue
  }

  private async load(more: boolean): Promise<void> {
    const puuid = this.puuid
    if (!puuid) return
    this.set({ loading: true, error: null })
    try {
      const first = !this.ids.length
      if (first) await this.fromDisk(puuid)
      if (first || !more) {
        const res = await this.lcu.get(`/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=${first ? HISTORY - 1 : PAGE - 1}`, 45_000)
        if (puuid !== this.puuid) return
        const ids: number[] = (res.games?.games ?? []).map((g: any) => g.gameId)
        this.ids = [...new Set([...this.ids, ...ids])].sort((a, b) => b - a)
      }
      const missing = () => {
        const known = new Set(this.state.items.map((m) => m.gameId))
        return this.ids.filter((id) => !known.has(id) && !this.unusable.has(id))
      }
      const newest = new Set(this.ids.slice(0, PAGE))
      const pending = more ? missing().slice(0, PAGE) : missing().filter((id) => newest.has(id))
      let failed = 0
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
          try {
            const m = await this.one(id, puuid)
            if (!m) this.unusable.add(id)
            if (m && puuid === this.puuid) this.set({ items: [...this.state.items, m].sort((a, b) => b.createdAt - a.createdAt) })
          } catch (e) { failed++; console.error('[matches]', id, e) }
        }
      }))
      this.set({
        loading: false, exhausted: !missing().length,
        error: failed ? tr(`${failed} мача не се заредиха.`, `${failed} matches did not load.`) : null
      })
      await this.fillDeaths(puuid)
    } catch (e) {
      console.error('[matches]', e)
      this.set({ loading: false, error: tr('Историята на мачовете не се зареди от клиента.', 'The client did not return your match history.') })
    }
  }

  private async one(gameId: number, puuid: string): Promise<MatchAnalysis | null> {
    const file = this.file(gameId, puuid)
    try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { /* first time */ }
    const m = await loadMatch(this.lcu, gameId, puuid)
    if (m?.complete) await this.save(m.result, puuid)
    return m?.result ?? null
  }

  private file(gameId: number, puuid: string): string { return path.join(this.cacheDir, `v${ANALYSIS_VERSION}`, puuid, `${gameId}.json`) }
  private async save(m: MatchAnalysis, puuid: string): Promise<void> {
    const file = this.file(m.gameId, puuid)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, JSON.stringify(m))
  }

  /** Games saved before the death map existed get their deaths from the timeline, once. */
  private async fillDeaths(puuid: string): Promise<void> {
    const pending = this.state.items.filter((m) => m.deaths === undefined && m.mapId === 11 && !this.noTimeline.has(m.gameId))
    const done = new Map<number, MatchAnalysis>()
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let m = pending.shift(); m; m = pending.shift()) {
        try {
          const full = { ...m, deaths: findDeaths(m, await this.lcu.get(`/lol-match-history/v1/game-timelines/${m.gameId}`)) }
          if (!full.deaths) { this.noTimeline.add(m.gameId); continue }
          await this.save(full, puuid)
          done.set(m.gameId, full)
        } catch (e) { this.noTimeline.add(m.gameId); console.error('[deaths]', m.gameId, e) }
      }
    }))
    if (done.size && puuid === this.puuid) this.set({ items: this.state.items.map((m) => done.get(m.gameId) ?? m) })
  }

  /** Games analysed before show at once, also those the client no longer lists. */
  private async fromDisk(puuid: string): Promise<void> {
    const dir = path.join(this.cacheDir, `v${ANALYSIS_VERSION}`, puuid)
    const names = await fs.readdir(dir).catch((): string[] => [])
    const ids = names.map((n) => Number(/^(\d+)\.json$/.exec(n)?.[1])).filter(Boolean).sort((a, b) => b - a).slice(0, HISTORY)
    const items = (await Promise.all(ids.map((id) => this.one(id, puuid).catch(() => null)))).filter((m) => m !== null)
    if (puuid === this.puuid && items.length) this.set({ items: items.sort((a, b) => b.createdAt - a.createdAt) })
  }

  records(): Map<number, MyRecord> {
    const out = new Map<number, MyRecord>()
    for (const m of this.state.items) {
      if (m.remake || m.mapId !== 11) continue
      const id = m.players.find((p) => p.pid === m.me)!.championId
      const r = out.get(id) ?? { games: 0, wins: 0, points: 0 }
      r.games++
      if (m.win) r.wins++
      out.set(id, r)
    }
    return out
  }

  private set(p: Partial<MatchesState>): void { this.state = { ...this.state, ...p }; this.changed() }
}
