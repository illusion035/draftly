import { tr, locale, setLang } from '../../shared/i18n'
import { createContext, useContext, useEffect, useState } from 'react'
import type { AppState, Champion, MatchesState, RankInfo, Role, ScoutState, StaticData } from '../../shared/types'

export interface Store { app: AppState; stat: StaticData; matches: MatchesState; scout: ScoutState; champion: (id: number) => Champion | undefined }
export const StoreContext = createContext<Store>(null!)
export const useStore = () => useContext(StoreContext)

export function useBoot(): { store: Store | null; error: string | null; retry: () => void } {
  const [app, setApp] = useState<AppState | null>(null)
  const [matches, setMatches] = useState<MatchesState | null>(null)
  const [scout, setScout] = useState<ScoutState>({})
  const [stat, setStat] = useState<{ data: StaticData; byId: Map<number, Champion> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const offs = [window.draftly.onState(setApp), window.draftly.onMatches(setMatches), window.draftly.onScout(setScout)]
    void window.draftly.getState().then(setApp)
    void window.draftly.getMatches().then(setMatches)
    return () => offs.forEach((off) => off())
  }, [])
  useEffect(() => {
    setError(null)
    window.draftly.getStatic()
      .then((data) => setStat({ data, byId: new Map(data.champions.map((c) => [c.id, c])) }))
      .catch(() => setError(tr('Данните за шампионите не се заредиха. Провери интернет връзката си.', 'The champion data did not load. Check your internet connection.')))
  }, [attempt])

  // Set before any child renders; the screens remount when it changes.
  if (app) setLang(app.settings.language)
  const store = app && matches && stat ? { app, matches, scout, stat: stat.data, champion: (id: number) => stat.byId.get(id) } : null
  return { store, error, retry: () => setAttempt((n) => n + 1) }
}

/** Ticks while a clock is on screen. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [active])
  return now
}

export const ROLE_NAME: Record<Role, string> = { top: 'Top', jungle: 'Jungle', mid: 'Mid', adc: 'ADC', support: 'Support' }

const QUEUES: Record<number, string> = {
  0: 'Custom', 400: 'Normal Draft', 420: 'Solo/Duo', 430: 'Normal Blind', 440: 'Flex', 450: 'ARAM', 480: 'Swiftplay', 490: 'Quickplay',
  700: 'Clash', 720: 'ARAM Clash', 900: 'ARURF', 1700: 'Arena', 1710: 'Arena', 1900: 'URF', 2300: 'Brawl', 2400: 'ARAM: Mayhem'
}
export const queueName = (id: number) => QUEUES[id] ?? tr('Специален режим', 'Special mode')

/** Kills and assists per death, e.g. "3,50 KDA"; no deaths count as one, as everywhere else in the app. */
export const kda = (p: { kills: number; deaths: number; assists: number }) => `${num((p.kills + p.assists) / Math.max(1, p.deaths), 2)} KDA`
export const num = (n: number, digits = 0) => n.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const signed = (n: number, digits = 0) => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n), digits)
export const pct = (x: number, digits = 0) => num(x * 100, digits) + '%'
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
export const games = (n: number) => (n === 1 ? tr('1 мач', '1 game') : tr(`${num(n)} мача`, `${num(n)} games`))
export const rankName = (r: RankInfo) => {
  const tier = r.tier[0] + r.tier.slice(1).toLowerCase()
  return ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(r.tier) ? tier : `${tier} ${r.division}`
}
export function ago(ts: number): string {
  const h = (Date.now() - ts) / 3.6e6
  if (h < 1) return tr('преди малко', 'just now')
  if (h < 24) { const n = Math.floor(h); return n === 1 ? tr('преди 1 час', '1 hour ago') : tr(`преди ${n} часа`, `${n} hours ago`) }
  const d = Math.floor(h / 24)
  if (d === 1) return tr('вчера', 'yesterday')
  return d < 30 ? tr(`преди ${d} дни`, `${d} days ago`) : new Date(ts).toLocaleDateString(locale())
}
