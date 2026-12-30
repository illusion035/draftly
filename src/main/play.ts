import { tr, type Pair } from '../shared/i18n'
import type { PlayState, Position } from '../shared/types'
import type { Lcu } from './lcu'

const TO_LCU: Record<Position, string> = { top: 'TOP', jungle: 'JUNGLE', mid: 'MIDDLE', adc: 'BOTTOM', support: 'UTILITY', fill: 'FILL' }
const FROM_LCU = Object.fromEntries(Object.entries(TO_LCU).map(([k, v]) => [v, k])) as Record<string, Position>
const STARTABLE = ['None', 'Lobby', 'EndOfGame']
const EMPTY: PlayState = { queueId: 0, isLeader: true, members: 0, positions: null, search: null, penaltyUntil: null }

/** Opens the right lobby, sets the roles, starts and stops the search, and follows its state. */
export class Play {
  state: PlayState = EMPTY
  private busy = false

  constructor(private lcu: Lcu, private phase: () => string, private changed: () => void, private readyWaitMs = 4000) {}

  onLobby(lobby: any): void {
    if (!lobby) return this.set({ queueId: 0, isLeader: true, members: 0, positions: null })
    const me = lobby.localMember ?? {}
    const first = FROM_LCU[me.firstPositionPreference]
    this.set({
      queueId: lobby.gameConfig?.queueId ?? 0, isLeader: !!me.isLeader, members: lobby.members?.length ?? 1,
      positions: first ? [first, FROM_LCU[me.secondPositionPreference] ?? 'fill'] : null
    })
  }

  onSearch(search: any): void {
    const penalty = penaltySeconds(search)
    const penaltyUntil = penalty > 0 ? Date.now() + penalty * 1000 : null
    if (!search?.isCurrentlyInQueue) return this.set({ search: null, penaltyUntil })
    const startedAt = Date.now() - (search.timeInQueue ?? 0) * 1000
    const old = this.state.search
    // The client reports every second; keep our own clock unless it really drifts.
    const steady = old && Math.abs(old.startedAt - startedAt) < 2000 ? old.startedAt : startedAt
    this.set({ search: { startedAt: steady, estimatedSec: Math.round(search.estimatedQueueTime ?? 0) }, penaltyUntil })
  }

  reset(): void { this.set(EMPTY) }

  async start(queueId: number, positions: [Position, Position]): Promise<void> {
    if (this.busy) return
    if (!STARTABLE.includes(this.phase())) throw new Error(tr('В момента не можеш да търсиш нов мач.', 'You can\'t queue right now.'))
    this.busy = true
    try {
      let lobby = await this.lcu.get('/lol-lobby/v2/lobby').catch(() => null)
      if (lobby && !lobby.localMember?.isLeader) throw new Error(tr('Само лидерът на лобито може да пусне търсенето.', 'Only the lobby leader can start the queue.'))
      if (lobby?.gameConfig?.queueId !== queueId) {
        await this.lcu.request('POST', '/lol-lobby/v2/lobby', { queueId })
        lobby = await this.lcu.get('/lol-lobby/v2/lobby')
      }
      if (lobby.gameConfig?.showPositionSelector) {
        const [first, second] = positions
        await this.lcu.request('PUT', '/lol-lobby/v2/lobby/members/localMember/position-preferences', {
          firstPreference: TO_LCU[first], secondPreference: first === 'fill' ? 'UNSELECTED' : TO_LCU[second]
        })
      }
      // A fresh lobby needs a moment before the client allows a search.
      for (const until = Date.now() + this.readyWaitMs; ;) {
        lobby = await this.lcu.get('/lol-lobby/v2/lobby')
        if (lobby.canStartActivity) break
        if (Date.now() > until) throw new Error(lobbyProblem(lobby))
        await new Promise((r) => setTimeout(r, 250))
      }
      await this.lcu.request('POST', '/lol-lobby/v2/lobby/matchmaking/search')
      const status = await this.lcu.get('/lol-lobby/v2/lobby/matchmaking/search-state').catch(() => null)
      if (status?.searchState === 'Error') {
        const left = penaltySeconds(status)
        throw new Error(left > 0 ? tr(`Имаш наказание за напуснат мач. Остават ${Math.ceil(left / 60)} мин.`, `You have a leaver penalty. ${Math.ceil(left / 60)} min left.`) : tr('Клиентът не пусна търсенето. Виж причината в него.', 'The client did not start the queue. It shows the reason.'))
      }
    } finally { this.busy = false }
  }

  async stop(): Promise<void> { await this.lcu.request('DELETE', '/lol-lobby/v2/lobby/matchmaking/search') }

  async reconnect(): Promise<void> { await this.lcu.request('POST', '/lol-gameflow/v1/reconnect') }

  private set(patch: Partial<PlayState>): void {
    const next = { ...this.state, ...patch }
    if (JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    this.changed()
  }
}

function penaltySeconds(s: any): number {
  return Math.max(0, s?.lowPriorityData?.penaltyTimeRemaining ?? 0, ...(s?.errors ?? []).map((e: any) => e.penaltyTimeRemaining ?? 0))
}

const PROBLEMS: [RegExp, Pair][] = [
  [/^Team(Max|Min)?Size|HighMMRMaxSize/, ['Групата ви е с неподходящ брой играчи за този режим.', 'Your party size does not fit this mode.']],
  [/Dodge|Leaver|ReadyCheckFail|TimedRestriction|Lockout/, ['Имаш временно наказание и още не можеш да търсиш мач.', 'You have a temporary penalty and can\'t queue yet.']],
  [/Suspen|Banned/, ['Достъпът до този режим е спрян за акаунт в лобито.', 'An account in the lobby is banned from this mode.']],
  [/Division|Skill|Rank|Mmr/, ['Ранковете в лобито не позволяват този режим.', 'The ranks in the lobby don\'t allow this mode.']],
  [/Level|MinNormalGames|NewPlayer|Prerequisite/, ['Акаунт в лобито още не е отключил този режим.', 'An account in the lobby hasn\'t unlocked this mode yet.']],
  [/AvailableChampion/, ['Нямаш достатъчно шампиони за този режим.', 'You don\'t own enough champions for this mode.']],
  [/^Queue/, ['Този режим е изключен в момента.', 'This mode is disabled right now.']]
]

export function lobbyProblem(lobby: any): string {
  const code: string = lobby.restrictions?.[0]?.restrictionCode ?? ''
  const known = PROBLEMS.find(([re]) => re.test(code))
  if (known) return tr(...known[1])
  if ((lobby.members ?? []).some((m: any) => m.ready === false)) return tr('Някой в лобито още не е готов.', 'Someone in the lobby is not ready yet.')
  return tr('Клиентът не позволява търсене от това лоби. Виж причината в него.', 'The client does not allow queueing from this lobby. It shows the reason.')
}
