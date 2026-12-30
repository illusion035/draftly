import { tr } from '../shared/i18n'
import { guessRoles, mainRole, type MyRecord } from '../shared/draft-logic'
import type { Build, DraftSlot, DraftState, ItemStatus, Role, RuneStatus, Settings, SpellStatus } from '../shared/types'
import { itemKey } from '../shared/build'
import { placeFlash, spellPair, type FlashSlot, type SpellPair } from '../shared/spells'
import type { Advisor } from './advisor'
import type { Lcu } from './lcu'
import { chooseChampion, myActions } from './champ-select'
import { applyItemSet, toItemSet } from './item-sets'
import { note } from './log'
import { applyRunePage } from './rune-pages'
import { applySpellPair, mapHasSpells } from './summoner-spells'

const ROLE_FROM_LCU: Record<string, Role> = { top: 'top', jungle: 'jungle', middle: 'mid', bottom: 'adc', utility: 'support' }

export interface DraftDeps {
  lcu: Lcu
  advisor: () => Promise<Advisor>
  settings: () => Settings
  myRecords: () => Map<number, MyRecord>
  championName: (id: number) => string
  changed: () => void
}

/** Pulls the parts we need out of the client's champion select session. */
export function readSession(s: any): Omit<DraftState, 'opponentId' | 'opponentManual' | 'suggestions' | 'banSuggestions' | 'teams' | 'build' | 'loading' | 'error'> {
  const actions: any[] = (s.actions ?? []).flat()
  const aram = !!s.benchEnabled
  const isLocked = (cellId: number, championId: number) =>
    !!championId && (aram || !actions.some((a) => a.type === 'pick' && a.actorCellId === cellId && !a.completed))
  const slot = (p: any): DraftSlot => ({
    cellId: p.cellId, championId: p.championId || p.championPickIntent || 0, locked: isLocked(p.cellId, p.championId),
    role: ROLE_FROM_LCU[p.assignedPosition] ?? null, isMe: p.cellId === s.localPlayerCellId
  })
  const allies = (s.myTeam ?? []).map(slot)
  const enemies = (s.theirTeam ?? []).map(slot)
  const me = allies.find((a: DraftSlot) => a.isMe)
  const bans = [...new Set<number>([
    ...(s.bans?.myTeamBans ?? []), ...(s.bans?.theirTeamBans ?? []),
    ...actions.filter((a) => a.type === 'ban' && a.completed).map((a) => a.championId)
  ])].filter((id) => id > 0)
  const current = actions.find((a) => a.actorCellId === s.localPlayerCellId && a.isInProgress && !a.completed)
  const mine = myActions(s)
  const left = s.timer?.adjustedTimeLeftInPhase
  // Rounded so that the client's frequent timer events do not count as changes.
  const endsAt = left > 0 && !s.timer.isInfinite ? Math.round(((s.timer.internalNowInEpochMs || Date.now()) + left) / 1000) * 1000 : null
  return {
    turn: current?.type === 'ban' || current?.type === 'pick' ? current.type : null, endsAt, phase: s.timer?.phase ?? '', aram, role: me?.role ?? null, allies, enemies, bans,
    canPick: !!mine.pick, banChampionId: mine.ban?.championId ?? 0, bench: aram ? (s.benchChampions ?? []).map((b: any) => b.championId).filter(Boolean) : [],
    myChampionId: me?.championId ?? 0, locked: !!me?.locked
  }
}

export class Draft {
  state: DraftState | null = null
  runeStatus: RuneStatus = { state: 'idle', perks: [], message: '' }
  itemStatus: ItemStatus = { state: 'idle', key: '', message: '' }
  spellStatus: SpellStatus = { state: 'idle', pair: null, message: '' }
  /** what the client shows for me right now */
  private mySpells: SpellPair | null = null
  private spellsFor = 0
  /** the client's events have caught up with the spells set here, so a later difference is the player's own change */
  private spellsSeen = false
  private manualSpellsFor = 0
  private flashSlot: FlashSlot | null = null
  private spellQueue: Promise<void> = Promise.resolve()
  private itemQueue: Promise<void> = Promise.resolve()
  private manualOpponent: number | null = null
  /** set once the player picks a page by hand, so automation does not overwrite it */
  private manualRunesFor = 0
  private pickable: Set<number> | null = null
  private lastKey = ''
  private run = 0
  private applyQueue: Promise<void> = Promise.resolve()

  constructor(private deps: DraftDeps) {}

  onSession(session: any): void {
    if (!session) return this.reset()
    const base = readSession(session)
    if (!this.state) {
      void this.deps.lcu.get<number[]>('/lol-champ-select/v1/pickable-champion-ids')
        .then((ids) => { this.pickable = ids?.length ? new Set(ids) : null; this.lastKey = ''; void this.refresh() })
        .catch(() => { this.pickable = null })
    }
    const prev = this.state
    // Guessed roles are ours, not the client's: keep them until the next recalculation.
    base.enemies = base.enemies.map((e) => {
      const old = prev?.enemies.find((x) => x.cellId === e.cellId)
      return old && old.championId === e.championId ? { ...e, role: old.role } : e
    })
    if (!base.role && prev?.myChampionId === base.myChampionId) base.role = prev.role
    this.state = {
      opponentId: null, opponentManual: false, suggestions: [], banSuggestions: [], build: null, teams: null, loading: false, error: null,
      ...this.state, ...base
    }
    this.watchSpells(session)
    this.deps.changed()
    void this.refresh()
  }

  reset(): void {
    this.run++
    this.manualOpponent = null
    this.manualRunesFor = 0
    this.pickable = null
    this.lastKey = ''
    this.runeStatus = { state: 'idle', perks: [], message: '' }
    this.itemStatus = { state: 'idle', key: '', message: '' }
    this.spellStatus = { state: 'idle', pair: null, message: '' }
    this.mySpells = null
    this.spellsFor = this.manualSpellsFor = 0
    this.spellsSeen = false
    if (this.state) { this.state = null; this.deps.changed() }
  }

  setOpponent(championId: number | null): void {
    this.manualOpponent = championId
    this.lastKey = ''
    void this.refresh()
  }

  settingsChanged(): void {
    const { autoSpells, flashSlot } = this.deps.settings()
    const moved = this.flashSlot !== null && this.flashSlot !== flashSlot
    this.flashSlot = flashSlot
    const s = this.state
    if (!s?.build) return
    this.autoApply(s.build)
    // Spells picked by hand stay, only Flash moves to its new place.
    if (moved && autoSpells && s.locked && this.mySpells && this.manualSpellsFor === s.myChampionId) void this.applySpells(placeFlash(this.mySpells, flashSlot), s.myChampionId)
  }

  private watchSpells(session: any): void {
    const me = (session.myTeam ?? []).find((p: any) => p.cellId === session.localPlayerCellId)
    this.mySpells = me?.spell1Id && me.spell2Id ? [me.spell1Id, me.spell2Id] : null
    this.flashSlot ??= this.deps.settings().flashSlot
    const { state, pair } = this.spellStatus
    if (!pair || !this.mySpells) return
    // The event can arrive before the write is confirmed, so it counts while still applying.
    if (this.mySpells.join() === pair.join()) { this.spellsSeen = true; return }
    if (!this.spellsSeen || state !== 'applied') return
    if (me.championId === this.spellsFor) this.manualSpellsFor = this.spellsFor
    this.spellStatus = { state: 'idle', pair: null, message: '' }
  }

  private async refresh(): Promise<void> {
    const s = this.state
    if (!s) return
    // The timer ticks often; only recompute when something that matters has changed.
    const key = JSON.stringify([s.aram, s.role, s.enemies.map((e) => e.championId), s.allies.map((a) => [a.championId, a.locked]), s.bans, this.manualOpponent])
    if (key === this.lastKey) return
    this.lastKey = key
    const run = ++this.run
    this.patch({ loading: true, error: null })
    try {
      const advisor = await this.deps.advisor()
      const meta = await advisor.meta()
      const picked = s.enemies.filter((e) => e.championId)
      const guessed = guessRoles(picked.map((e) => e.championId), meta)
      const enemies = s.enemies.map((e) => ({ ...e, role: s.aram ? null : guessed[picked.indexOf(e)] ?? null }))
      const role = s.aram ? null : s.role ?? (s.myChampionId ? mainRole(s.myChampionId, meta) : null)
      const manual = picked.some((e) => e.championId === this.manualOpponent) ? this.manualOpponent : null
      const opponentId = manual ?? (role ? enemies.find((e) => e.role === role)?.championId ?? null : null)
      const taken = new Set([...s.bans, ...s.enemies, ...s.allies.filter((a) => !a.isMe && a.locked)].map((x) => (typeof x === 'number' ? x : x.championId)))

      const [suggestions, banSuggestions, build] = await Promise.all([
        role && !s.locked ? advisor.picks({ role, opponentId, mine: this.deps.myRecords(), unavailable: taken, pickable: this.pickable }) : [],
        role && !s.locked && s.myChampionId ? advisor.bans(s.myChampionId, role, taken).catch(() => []) : [],
        s.myChampionId ? advisor.build(s.myChampionId, role, opponentId, s.aram) : null
      ])
      if (run !== this.run) return
      this.patch({ enemies, role, opponentId, opponentManual: !!manual, suggestions, banSuggestions, build, loading: false })
      if (build) this.autoApply(build)
      void this.compare(run, advisor)
    } catch (e) {
      if (run !== this.run) return
      console.error('[draft]', e)
      this.lastKey = ''
      this.patch({ loading: false, error: tr('Статистиките не се заредиха. Провери интернет връзката си.', 'The stats did not load. Check your internet connection.') })
    }
  }

  /** Needs up to ten lookups, so it follows after the advice instead of holding it back. */
  private async compare(run: number, advisor: Advisor): Promise<void> {
    const s = this.state
    if (!s) return
    const list = (slots: DraftSlot[]) => slots.filter((x) => x.championId).map((x) => ({ championId: x.championId, role: x.role }))
    const allies = list(s.allies), enemies = list(s.enemies)
    const teams = s.aram || !allies.length || !enemies.length ? null : await advisor.compare(allies, enemies).catch(() => null)
    if (run === this.run) this.patch({ teams })
  }

  /** Shows (or locks) a champion in the client. Resolves to an error message, or null. */
  async choose(championId: number, kind: 'pick' | 'ban', lock: boolean): Promise<string | null> {
    try {
      await chooseChampion(this.deps.lcu, championId, kind, lock)
      note(`select: ${kind} ${lock ? 'locked' : 'shown'}`)
      return null
    } catch (e) {
      note(`select: ${kind} ${lock ? 'lock' : 'show'} failed: ${(e as Error).message}`)
      return (e as Error).message
    }
  }

  private patch(p: Partial<DraftState>): void {
    if (!this.state) return
    this.state = { ...this.state, ...p }
    this.deps.changed()
  }

  private autoApply(build: Build): void {
    const s = this.state
    if (s?.locked && this.deps.settings().autoItems && build.core && itemKey(build) !== this.itemStatus.key) void this.applyItems(build, s.aram)
    if (s?.locked && this.deps.settings().autoSpells && this.manualSpellsFor !== build.championId) {
      const pair = spellPair(build, this.deps.settings().flashSlot)
      if (pair && (pair.join() !== this.spellStatus.pair?.join() || this.spellsFor !== build.championId)) void this.applySpells(pair, build.championId)
    }
    if (!s?.locked || !this.deps.settings().autoRunes || this.manualRunesFor === build.championId) return
    const page = build.runes[0]
    if (page && page.perks.join() !== this.runeStatus.perks.join()) void this.apply(build, 0, false)
  }

  async apply(build: Build, index: number, manual = true): Promise<RuneStatus> {
    if (manual) this.manualRunesFor = build.championId
    const page = build.runes[index]
    if (!page) return this.runeStatus
    const label = this.deps.championName(build.championId) +
      (build.source === 'matchup' && build.opponentId ? ` vs ${this.deps.championName(build.opponentId)}` : '')
    // One write at a time: two overlapping delete/create pairs would leave extra pages behind.
    const job = this.applyQueue.then(async () => {
      if (!manual && this.manualRunesFor === build.championId) return
      this.setStatus({ state: 'applying', perks: page.perks, message: '' })
      try {
        await applyRunePage(this.deps.lcu, page, label)
        this.setStatus({ state: 'applied', perks: page.perks, message: tr(`Руните са сложени: ${label}`, `Runes set: ${label}`) })
      } catch (e) {
        this.setStatus({ state: 'error', perks: [], message: (e as Error).message })
      }
    })
    this.applyQueue = job
    await job
    return this.runeStatus
  }

  /** Puts the build into the in-game shop. */
  async applyItems(build: Build, aram = !build.role): Promise<void> {
    const key = itemKey(build)
    const status = (s: ItemStatus) => { this.itemStatus = s; this.deps.changed() }
    status({ state: 'applying', key, message: '' })
    this.itemQueue = this.itemQueue.then(async () => {
      if (this.itemStatus.key !== key) return // a newer build is waiting
      try {
        const name = this.deps.championName
        await applyItemSet(this.deps.lcu, toItemSet(build, aram, { me: name(build.championId), opponent: build.opponentId ? name(build.opponentId) : null }))
        note('items: set written')
        if (this.itemStatus.key === key) status({ state: 'applied', key, message: '' })
      } catch (e) {
        note(`items: failed: ${(e as Error).message}`)
        if (this.itemStatus.key === key) status({ state: 'error', key, message: (e as Error).message })
      }
    })
    await this.itemQueue
  }

  /** The button: back to the recommended spells, also after a change by hand. */
  async chooseSpells(build: Build): Promise<void> {
    const pair = spellPair(build, this.deps.settings().flashSlot)
    if (!this.state || !pair) return
    this.manualSpellsFor = 0
    await this.applySpells(pair, build.championId)
  }

  private async applySpells(pair: SpellPair, championId: number): Promise<void> {
    const status = (state: SpellStatus['state'], message = '') => { this.spellStatus = { state, pair, message }; this.deps.changed() }
    const latest = () => this.spellStatus.pair === pair
    this.spellsFor = championId
    this.spellsSeen = false
    status('applying')
    this.spellQueue = this.spellQueue.then(async () => {
      if (!latest()) return // a newer pair is waiting, or the draft is over
      try {
        if (!(await mapHasSpells(this.deps.lcu))) { if (latest()) status('idle'); return }
        if (!latest()) return
        await applySpellPair(this.deps.lcu, pair)
        note(`spells: set ${pair.join('+')}`)
        if (latest()) status('applied')
      } catch (e) {
        note(`spells: failed: ${(e as Error).message}`)
        if (latest()) status('error', (e as Error).message)
      }
    })
    await this.spellQueue
  }

  private setStatus(s: RuneStatus): void { this.runeStatus = s; this.deps.changed() }
}
