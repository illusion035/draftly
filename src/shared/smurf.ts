import { tr, locale, type Pair } from './i18n'
import type { Player, PlayerFacts, Role } from './types'

export interface SmurfReport {
  percent: number
  verdict: 'smurf' | 'likely' | 'maybe' | 'clean'
  /** what points to a smurf, strongest first */
  reasons: string[]
  /** what speaks against it */
  against: string[]
  sample: { games: number; wins: number; winRate: number; kda: number; monster: number } | null
}

export const SMURF_LABEL: Record<SmurfReport['verdict'], Pair> = {
  smurf: ['Смърф', 'Smurf'], likely: ['Вероятно смърф', 'Likely smurf'], maybe: ['Съмнителен', 'Suspicious'], clean: ['Не изглежда смърф', 'Doesn\'t look like a smurf']
}

const clamp = (x: number, max: number) => Math.max(0, Math.min(max, x))
const num = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 })
const HIGH = ['EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER']

/** A game someone plainly outclasses: many kills and at least five takedowns per death. */
export const isMonster = (g: { kills: number; deaths: number; assists: number }) =>
  g.kills >= 10 && (g.kills + g.assists) / Math.max(1, g.deaths) >= 5

/**
 * An estimate, not proof. Two things must meet for a high number: a young account and results far
 * above the lobby. Thresholds come from real lobbies, where the usual KDA (assists x0.7) is about 1.7.
 * The client hides other players' losses, so win rate uses their recent games, never the ranked record.
 */
export function smurfReport(f: PlayerFacts, now?: Pick<Player, 'kills' | 'deaths' | 'assists' | 'role'>): SmurfReport {
  const found: { points: number; text: string }[] = []
  const against: string[] = []
  const add = (points: number, text: string) => { if (points >= 1) found.push({ points, text }) }

  const L = f.level
  add(L <= 40 ? 22 : L <= 60 ? 18 : L <= 90 ? 12 : L <= 130 ? 6 : 0, L <= 90 ? tr(`Нов акаунт, ниво ${L}`, `New account, level ${L}`) : tr(`Сравнително нов акаунт, ниво ${L}`, `Fairly new account, level ${L}`))
  // Old accounts can be simply good or in form; the same results mean much less there.
  const trust = L <= 90 ? 1 : L <= 130 ? 0.85 : L <= 200 ? 0.6 : L <= 400 ? 0.3 : 0.12
  if (L > 200) against.push(tr(`Стар акаунт, ниво ${L}`, `Old account, level ${L}`))

  let sample: SmurfReport['sample'] = null
  const games = f.games ?? []
  if (games.length) {
    const sum = (get: (g: (typeof games)[number]) => number) => games.reduce((t, g) => t + get(g), 0)
    const wins = games.filter((g) => g.win).length
    const kda = (sum((g) => g.kills) + 0.7 * sum((g) => g.assists)) / Math.max(1, sum((g) => g.deaths))
    const monster = games.filter(isMonster).length
    const winRate = wins / games.length
    sample = { games: games.length, wins, winRate, kda, monster }
    const steady = (wins + 4) / (games.length + 8)
    add(clamp((steady - 0.54) * 150, 25) * trust, tr(`${wins} победи в последните ${games.length} мача`, `${wins} wins in the last ${games.length} games`))
    // Few games prove little, so averages count in proportion to the sample.
    const weight = Math.min(1, games.length / 8)
    add(clamp((kda - 2.3) * 9, 26) * weight * trust, tr(`KDA ${num(kda)} средно, при обичайно около 1,7`, `KDA ${num(kda)} on average, about 1.7 is usual`))
    add(clamp((monster / games.length) * 55, 22) * weight * trust, tr(`${monster} от ${games.length} мача с разгромен резултат`, `${monster} of ${games.length} games with a crushing score`))
    if (kda < 1.8) against.push(tr(`Обикновено KDA, ${num(kda)}`, `Ordinary KDA, ${num(kda)}`))
    if (winRate <= 0.5) against.push(tr(`${wins} победи в ${games.length} мача`, `${wins} wins in ${games.length} games`))
  }
  if (L <= 100 && f.rank && HIGH.includes(f.rank.tier)) add(12, tr('Висок ранк за толкова нов акаунт', 'High rank for such a new account'))
  else if (L <= 60 && f.rank?.tier === 'PLATINUM') add(6, tr('Platinum на съвсем нов акаунт', 'Platinum on a brand new account'))
  if (now && isMonster(now)) add(10 * trust, tr(`${now.kills}/${now.deaths}/${now.assists} в този мач`, `${now.kills}/${now.deaths}/${now.assists} in this game`))

  let total = found.reduce((t, r) => t + r.points, 0)
  if (sample && sample.games >= 8 && sample.kda < 1.8 && sample.winRate <= 0.5) total *= 0.5
  const percent = Math.round(clamp(total, 99))
  return {
    percent, verdict: percent >= 80 ? 'smurf' : percent >= 60 ? 'likely' : percent >= 35 ? 'maybe' : 'clean',
    reasons: found.sort((a, b) => b.points - a.points).map((r) => r.text), against, sample
  }
}

/** Advice for playing against one. */
export const smurfPlan = (role: Role | null): string =>
  role === 'jungle' ? tr('Не му давай битки едно на едно в джунглата. Отговаряй от другата страна на картата.', 'Don\'t give them one on one fights in the jungle. Answer on the other side of the map.')
    : tr('Не го дуелирай сам. Дръж вълната близо до кулата си и викай помощ: спрян, той губи цялото си предимство.', 'Don\'t duel them alone. Keep the wave near your tower and call for help: once shut down, they lose their whole advantage.')
