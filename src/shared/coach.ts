import { turnedBy } from './analysis'
import { tr, locale, type Pair } from './i18n'
import type { ChampionLine, Insights } from './insights'
import { MIN_GAMES } from './insights'
import type { LiveGame, MatchAnalysis, Player, RankInfo } from './types'

const pct = (x: number) => Math.round(x * 100) + '%'
const one = (x: number) => x.toLocaleString(locale(), { maximumFractionDigits: 1 })
const rival = (m: MatchAnalysis, p: Player) => (p.role ? m.players.find((o) => o.role === p.role && o.team !== p.team) : undefined)
const mine = (m: MatchAnalysis) => m.players.find((p) => p.pid === m.me)!

/* ---------- next game goal ---------- */
export interface Goal { id: string; title: string; how: string; /** the number in the title, when it is a personal one */ target?: number; /** oldest first */ hits: boolean[] }

interface GoalDef { title: (x: Insights) => string; how: Pair; hit: (p: Player, o: Player, m: MatchAnalysis, x: Insights) => boolean }
const target = (x: Insights, id: string) => x.metrics.find((m) => m.id === id)!
const deathCap = (x: Insights) => Math.max(4, Math.round(target(x, 'deaths').mine - 2))
const csGoal = (x: Insights) => Math.round((target(x, 'cs').mine + 0.5) * 10) / 10
const GOALS: Record<string, GoalDef> = {
  pinks: { title: () => tr('Купи поне 2 Control Ward-а', 'Buy at least 2 Control Wards'), how: ['Един при първото връщане, един преди втория дракон.', 'One on your first recall, one before the second dragon.'], hit: (p) => p.controlWards >= 2 },
  early: { title: () => tr('Най-много 1 смърт до 14-ата минута', 'At most 1 death before 14 minutes'), how: ['Не минавай реката, докато не знаеш къде е вражеският джънглър.', 'Don\'t cross the river until you know where the enemy jungler is.'], hit: (p) => p.earlyDeaths <= 1 },
  deaths: { title: (x) => tr(`Най-много ${deathCap(x)} смърти`, `At most ${deathCap(x)} deaths`), how: ['Преди всяка битка се питай: ако я загубим, какво губим?', 'Before every fight ask: if we lose it, what do we lose?'], hit: (p, _o, _m, x) => p.deaths <= deathCap(x) },
  cs: { title: (x) => tr(`Поне ${one(csGoal(x))} CS на минута`, `At least ${one(csGoal(x))} CS per minute`), how: ['Прибери вълната на страничния лейн, преди да тръгнеш към битка.', 'Collect the side lane wave before you head to a fight.'], hit: (p, _o, m, x) => p.cs / (m.duration / 60) >= csGoal(x) },
  gold14: { title: () => tr('Не изоставай с повече от 300 злато в 14-ата минута', 'Be no more than 300 gold behind at 14 minutes'), how: ['В труден matchup вземай само сигурния фарм.', 'In a hard matchup take only the safe farm.'], hit: (p, o) => !!p.at14 && !!o.at14 && p.at14.gold - o.at14.gold >= -300 },
  kp: { title: () => tr('Участвай в поне половината убийства', 'Take part in at least half of the kills'), how: ['Тръгвай към обекта 40 секунди преди да се появи.', 'Head to the objective 40 seconds before it spawns.'], hit: (p) => p.kp >= 0.5 },
  dmg: { title: () => tr('Повече щети от опонента си', 'More damage than your opponent'), how: ['Удряй най-близката безопасна цел, не чакай перфектната.', 'Hit the closest safe target, don\'t wait for the perfect one.'], hit: (p, o) => p.damage > o.damage },
  vision: { title: () => tr('По-висок vision score от опонента си', 'Higher vision score than your opponent'), how: ['Ползвай trinket-а веднага щом се зареди.', 'Use your trinket as soon as it is up.'], hit: (p, o) => p.vision > o.vision }
}

/** One concrete goal from the weakest area, with how often it was met lately. */
export function nextGoal(x: Insights, matches: MatchAnalysis[]): Goal | null {
  const weakest = x.metrics.find((m) => GOALS[m.id])
  if (!weakest || weakest.edge > -0.03) return null
  const def = GOALS[weakest.id]
  const hits = [...matches].sort((a, b) => b.createdAt - a.createdAt).flatMap((m) => {
    const p = mine(m)
    const o = rival(m, p)
    return o && !m.remake && (p.role !== 'support' || (weakest.id !== 'cs' && weakest.id !== 'dmg')) ? [def.hit(p, o, m, x)] : []
  }).slice(0, 5).reverse()
  const target = weakest.id === 'deaths' ? deathCap(x) : weakest.id === 'cs' ? csGoal(x) : undefined
  return { id: weakest.id, title: def.title(x), how: tr(...def.how), target, hits }
}

/* ---------- motivation: every line rests on a real number ---------- */
const pick = <T>(list: T[], seed: number): T | undefined => list[Math.abs(Math.floor(seed)) % (list.length || 1)]

export function bestChampion(x: Insights): ChampionLine | undefined {
  return x.champions.filter((c) => c.games >= 3 && c.wins / c.games >= 0.5).sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)[0]
}

/** Shown before a game. The seed changes hourly, so the line does not jump around. */
export function hypeLine(x: Insights, rank: RankInfo | null, championName: (id: number) => string, seed: number): string | null {
  if (x.games < MIN_GAMES) return null
  const lines: string[] = []
  const best = bestChampion(x)
  if (best) lines.push(tr(`Твоят ${championName(best.championId)} печели ${best.wins} от ${best.games}. Врагът още не знае какво го чака.`, `Your ${championName(best.championId)} wins ${best.wins} of ${best.games}. They don't know what's coming.`))
  if (x.lanes.total && x.lanes.gapped > x.lanes.gotGapped) lines.push(tr(`Гапнал си ${x.lanes.gapped} опонента в последните ${x.lanes.total} мача. Кой е следващият?`, `You gapped ${x.lanes.gapped} opponents in the last ${x.lanes.total} games. Who's next?`))
  if (x.whenAhead.games >= 3 && x.whenAhead.wins / x.whenAhead.games >= 0.6) lines.push(tr(`Спечелиш ли лейна, печелиш ${x.whenAhead.wins} от ${x.whenAhead.games} мача. Знаеш какво да правиш.`, `When you win lane, you win ${x.whenAhead.wins} of ${x.whenAhead.games} games. You know what to do.`))
  if (rank && !['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(rank.tier) && rank.lp >= 50) lines.push(tr(`Още ${100 - rank.lp} LP до следващата дивизия. Някой там отсреща ще ги плати.`, `${100 - rank.lp} LP to the next division. Someone on the other side will pay for them.`))
  const strong = x.metrics.filter((m) => m.edge >= 0.08).at(-1)
  if (strong?.id === 'dmg') lines.push(tr(`Правиш ${pct(strong.mine)} от щетите на отбора си, опонентите ти ${pct(strong.theirs)}. Удряй.`, `You deal ${pct(strong.mine)} of your team's damage, your opponents ${pct(strong.theirs)}. Keep hitting.`))
  if (strong?.id === 'kp') lines.push(tr(`Участваш в ${pct(strong.mine)} от убийствата. Където си ти, там пада някой.`, `You take part in ${pct(strong.mine)} of the kills. Where you go, someone falls.`))
  return pick(lines, seed) ?? tr('Нов мач, нов резултат. Покажи им кой е по-добрият.', 'New game, new score. Show them who\'s better.')
}

/** Shown while playing; compares only what the scoreboard shows. */
export function liveLine(g: LiveGame, seconds: number, name: (id: number) => string, rivalSmurf: boolean): string | null {
  const me = g.players.find((p) => p.isMe)
  if (!me || seconds < 90) return tr('Първите минути са твои. Спокойно и точно.', 'The first minutes are yours. Calm and precise.')
  const foe = me.role ? g.players.find((p) => !p.ally && p.role === me.role) : undefined
  const kills = (ally: boolean) => g.players.filter((p) => p.ally === ally).reduce((t, p) => t + p.kills, 0)
  if (foe) {
    const who = name(foe.championId)
    const edge = (me.kills - me.deaths - foe.kills + foe.deaths) * 15 + (me.cs - foe.cs) + (me.level - foe.level) * 15
    if (rivalSmurf && edge >= 0) return tr(`${who} прилича на смърф, а ти го държиш. Точно така се бият смърфове.`, `${who} looks like a smurf and you are holding them. That's how you beat smurfs.`)
    if (rivalSmurf) return tr(`${who} прилича на смърф. Не му давай лесни убийства, играй с отбора и го спрете заедно.`, `${who} looks like a smurf. Give no easy kills, play with your team and shut them down together.`)
    if (foe.deaths >= 4 && edge > 30) return tr(`${who} вече умря ${foe.deaths} пъти. Не го пускай да диша, но не се увличай.`, `${who} already died ${foe.deaths} times. Don't let them breathe, but don't get greedy.`)
    if (edge >= 45) return tr(`Гапваш ${who}. Превърни го в кула или дракон.`, `You are gapping ${who}. Turn it into a tower or a dragon.`)
    if (edge <= -45) return tr(`${who} води сега. Вземай сигурния фарм, един добър fight връща всичко.`, `${who} is ahead for now. Take the safe farm, one good fight brings it all back.`)
  }
  const diff = kills(true) - kills(false)
  if (diff >= 6) return tr('Отборът ви мачка. Вземете обекта и затворете играта.', 'Your team is crushing it. Take the objective and close the game.')
  if (diff <= -6) return tr('Изоставате, но мачът не е свършил. Чакайте тяхната грешка при обекта.', 'You are behind, but it isn\'t over. Wait for their mistake at the objective.')
  return tr('Равна игра. Следващият обект решава, бъди там пръв.', 'Even game. The next objective decides, be there first.')
}

/** Headline above a finished match. */
export function afterLine(m: MatchAnalysis, name: (id: number) => string, smurfs: Player[]): string {
  const p = mine(m)
  const o = rival(m, p)
  const lane = m.lanes.find((l) => l.role === p.role)
  const turned = lane ? turnedBy(m, lane) : null
  const wonLane = !!lane?.winner && lane.winner === p.team && !turned
  const enemySmurf = smurfs.find((s) => s.team !== p.team)
  if (m.remake) return tr('Римейк. Не се брои.', 'Remake. It doesn\'t count.')
  if (m.win && enemySmurf) return tr(`Победихте отбор с вероятен смърф на ${name(enemySmurf.championId)}. Това е победа с гръб.`, `You beat a team with a likely smurf on ${name(enemySmurf.championId)}. That's a win to be proud of.`)
  if (m.win && p.badge === 'MVP') return tr('Ти си MVP, най-добрият в победилия отбор. Носи ги и в следващия.', 'You are the MVP, the best on the winning team. Carry the next one too.')
  if (m.win && wonLane && lane!.level >= 2 && o) return tr(`${name(o.championId)} ще те сънува тази нощ.`, `${name(o.championId)} will see you in their dreams tonight.`)
  if (m.win && turned === p.team && o) return tr(`Започна зад ${name(o.championId)}, но го обърна. Така се печели.`, `You started behind ${name(o.championId)} and came back. That's how you win.`)
  if (m.win) return tr('Победата си е победа. Продължавай в същия дух.', 'A win is a win. Keep it up.')
  if (enemySmurf && enemySmurf.pid === o?.pid) return tr(`Срещу теб беше вероятен смърф. Това не е честен лейн, не се обвинявай за него.`, `You were against a likely smurf. That's not a fair lane, don't blame yourself for it.`)
  if (enemySmurf) return tr(`Във вражеския отбор имаше вероятен смърф на ${name(enemySmurf.championId)}. Главата горе.`, `The enemy team had a likely smurf on ${name(enemySmurf.championId)}. Chin up.`)
  if (p.badge === 'ACE') return tr('Ти си SVP, най-добрият в отбора си. С тази игра победите идват.', 'You are the SVP, the best on your team. Play like this and the wins will come.')
  if (wonLane) return tr('Лейна си го спечели. Остава да го превърнеш в победа.', 'You won your lane. Now turn that into a win.')
  return tr('Тежък мач. Вземи един урок от минусите и ги бий в следващия.', 'Tough game. Take one lesson from the minuses and beat them in the next one.')
}
