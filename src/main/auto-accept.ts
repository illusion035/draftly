import type { ReadyCheck, Settings } from '../shared/types'
import type { Lcu } from './lcu'
import { note } from './log'

const URL = '/lol-matchmaking/v1/ready-check'
/** The client has two doors to the same button; the second is used when the first fails. */
const ACCEPT = [`${URL}/accept`, '/lol-lobby-team-builder/v1/ready-check/accept']
const POLL_MS = 700
const RETRY_MS = 400
const TRIES = 20

/**
 * Accepts a found match after the chosen delay, unless the player answers or skips first.
 * Listens to events and also asks the client while a match is up, so a lost event cannot cost a match,
 * and repeats until the client itself says "accepted".
 */
export class AutoAccept {
  state: ReadyCheck | null = null
  private timer: NodeJS.Timeout | null = null
  private poll: NodeJS.Timeout | null = null
  /** changes whenever a running attempt must stop */
  private run = 0

  constructor(private lcu: Lcu, private settings: () => Settings, private changed: () => void) {}

  onPhase(phase: string): void {
    if (phase !== 'ReadyCheck') return this.reset()
    if (this.poll) return
    const ask = () => void this.lcu.get(URL).then((d) => { if (this.poll) this.onReadyCheck(d) }, () => {})
    this.poll = setInterval(ask, POLL_MS)
    ask()
  }

  onReadyCheck(data: any): void {
    if (!data || data.state !== 'InProgress') return this.clear()
    if (data.playerResponse && data.playerResponse !== 'None') {
      const next = data.playerResponse === 'Accepted' ? 'accepted' : 'skipped'
      if (this.state?.state === next) return
      this.stop()
      note(`accept: client says ${data.playerResponse}`)
      return this.set({ acceptAt: null, state: next })
    }
    if (this.state) return
    note(`accept: match found, automatic ${this.settings().autoAccept ? 'on' : 'off'}`)
    if (this.settings().autoAccept) this.arm(Number(data.timer) || 0)
    else this.set({ acceptAt: null, state: 'manual' })
  }

  /** The switch also counts for a match that is already on screen. */
  settingsChanged(): void {
    const { autoAccept } = this.settings()
    if (autoAccept && this.state?.state === 'manual') this.arm(0)
    else if (!autoAccept && this.state?.state === 'pending' && this.state.acceptAt) { this.stop(); this.set({ acceptAt: null, state: 'manual' }) }
  }

  skip(): void {
    if (this.state?.state !== 'pending') return
    this.stop()
    this.set({ acceptAt: null, state: 'skipped' })
  }

  /** The player pressed "accept" here instead of in the client. */
  acceptNow(): Promise<void> {
    if (!this.state || this.state.state === 'accepted') return Promise.resolve()
    this.stop()
    this.set({ acceptAt: null, state: 'pending' })
    return this.accept()
  }

  reset(): void {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
    this.clear()
  }

  /** `shown` is how many seconds the match has already been on screen. */
  private arm(shown: number): void {
    const wait = Math.max(0, Math.min(8, this.settings().acceptDelaySec) - shown) * 1000
    this.stop()
    this.timer = setTimeout(() => void this.accept(), wait)
    this.set({ acceptAt: Date.now() + wait, state: 'pending' })
  }

  private async accept(): Promise<void> {
    this.stop()
    const run = this.run
    for (let i = 0; i < TRIES; i++) {
      try {
        const check = await this.lcu.get(URL)
        if (run !== this.run) return
        if (check?.state !== 'InProgress' || check.playerResponse !== 'None') return this.onReadyCheck(check)
        await this.lcu.request('POST', ACCEPT[i % 2])
        note(`accept: sent, try ${i + 1}`)
      } catch (e) { note(`accept: try ${i + 1} failed: ${(e as Error).message}`) }
      if (run !== this.run) return
      await new Promise((r) => setTimeout(r, i ? RETRY_MS : 100))
      if (run !== this.run) return
    }
    this.set({ acceptAt: null, state: 'manual' })
  }

  private stop(): void {
    this.run++
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private clear(): void {
    this.stop()
    if (this.state) this.set(null)
  }

  private set(state: ReadyCheck | null): void { this.state = state; this.changed() }
}
