import fs from 'node:fs'
import path from 'node:path'
import type { Book, BookPlayer } from '../shared/types'

const KEEP = 24
const NOTE_MAX = 600

/** Remembers opened players and the user's own matchup notes, only on this computer. */
export class BookStore {
  value: Book = { players: [], notes: {} }
  constructor(private file: string) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(saved.players)) this.value.players = saved.players.filter((p: BookPlayer) => p && typeof p.puuid === 'string' && typeof p.name === 'string')
      if (saved.notes && typeof saved.notes === 'object') this.value.notes = saved.notes
    } catch { /* first start */ }
  }

  visited(p: Omit<BookPlayer, 'at' | 'pinned'>, at = Date.now()): void {
    const old = this.value.players.find((x) => x.puuid === p.puuid)
    const all = [{ ...p, at, pinned: old?.pinned ?? false }, ...this.value.players.filter((x) => x !== old)]
    // Pinned players stay however long ago they were opened.
    let recent = 0
    this.save({ players: all.filter((x) => x.pinned || recent++ < KEEP) })
  }
  pin(puuid: string, pinned: boolean): void {
    this.save({ players: this.value.players.map((p) => (p.puuid === puuid ? { ...p, pinned: !!pinned } : p)) })
  }
  note(championId: number, text: string): void {
    const notes = { ...this.value.notes }
    const clean = String(text).trim().slice(0, NOTE_MAX)
    if (clean) notes[Number(championId)] = clean
    else delete notes[Number(championId)]
    this.save({ notes })
  }

  private save(patch: Partial<Book>): void {
    this.value = { ...this.value, ...patch }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.value))
    fs.renameSync(this.file + '.tmp', this.file)
  }
}
