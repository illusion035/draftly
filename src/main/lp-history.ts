import fs from 'node:fs'
import path from 'node:path'
import type { LpPoint, RankInfo } from '../shared/types'

/** Remembers Solo/Duo rank over time. Riot does not provide past LP, so it starts with the first run. */
export class LpHistory {
  points: LpPoint[] = []
  private file = ''
  constructor(private dir: string) {}

  open(puuid: string): void {
    this.file = path.join(this.dir, `${puuid}.json`)
    try { this.points = JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch { this.points = [] }
  }

  record(rank: RankInfo | null, at = Date.now()): void {
    if (!rank || !this.file) return
    const last = this.points.at(-1)
    if (last && last.tier === rank.tier && last.division === rank.division && last.lp === rank.lp) return
    this.points = [...this.points, { at, tier: rank.tier, division: rank.division, lp: rank.lp }]
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(this.points))
  }
}
