import { tr, locale } from './i18n'
import { assignRoles } from './assign'
import { findDeaths } from './deaths'
import { ROLES, type GapLevel, type LaneResult, type MatchAnalysis, type Player, type Role, type Snapshot, type Tip } from './types'

export const ANALYSIS_VERSION = 2
const SMITE = 11
const LANE_MINUTE = 14
export const REMAKE_SECONDS = 300

/* The client stores the role quest item each player had, which identifies the role directly.
   ADC has no item of its own: its quest slot holds boots. */
const ROLE_ITEMS: Record<number, Role> = { 1220: 'top', 1221: 'top', 1209: 'jungle', 1206: 'mid', 1208: 'support', 2055: 'support' }
const BOOTS = new Set([1001, 3005, 3006, 3008, 3009, 3010, 3020, 3047, 3111, 3117, 3158])

function roleFit(p: any, role: Role, supportCs: number): number {
  const s = p.stats
  let score = 0
  const item = s.roleBoundItem
  if (ROLE_ITEMS[item] === role) score += 6
  if (BOOTS.has(item) && role === 'adc') score += 5
  if ((p.spell1Id === SMITE || p.spell2Id === SMITE) === (role === 'jungle')) score += 4
  const lane = p.timeline?.lane
  const pos = p.timeline?.role
  if (lane === 'TOP' && role === 'top') score += 2
  if (lane === 'JUNGLE' && role === 'jungle') score += 1
  if (lane === 'MIDDLE' && role === 'mid') score += 2
  if (lane === 'BOTTOM' && (role === 'adc' || role === 'support')) score += 2
  if (pos === 'SUPPORT' && role === 'support') score += 1
  if (pos === 'CARRY' && role === 'adc') score += 1
  if (role === 'support' && cs(s) === supportCs) score += 2
  return score
}

/** One player without the rest of the game: the best fitting role, or null when two fit equally. */
export function guessRole(p: any): Role | null {
  const fit = ROLES.map((role) => ({ role, score: roleFit(p, role, -1) })).sort((a, b) => b.score - a.score)
  return fit[0].score > fit[1].score ? fit[0].role : null
}

const cs = (s: any) => (s.totalMinionsKilled ?? 0) + (s.neutralMinionsKilled ?? 0)
const clamp = (x: number) => Math.max(0, Math.min(1, x))

function snapshot(frames: any[], pid: number, minute: number): Snapshot | null {
  if (!frames?.length) return null
  const m = Math.min(minute, frames.length - 1)
  const f = frames[m]?.participantFrames?.[pid]
  return f ? { minute: m, gold: f.totalGold, xp: f.xp, cs: f.minionsKilled + f.jungleMinionsKilled } : null
}

const LANE_SCALE: Record<Role, number> = { top: 1, mid: 1, adc: 1, jungle: 0.85, support: 0.65 }

export function judgeLane(role: Role, goldDiff: number, xpDiff: number): { points: number; winner: 100 | 200 | null; level: GapLevel } {
  const points = Math.round((goldDiff + 0.6 * xpDiff) / LANE_SCALE[role])
  const abs = Math.abs(points)
  const level: GapLevel = abs < 600 ? 0 : abs < 1700 ? 1 : abs < 3200 ? 2 : 3
  return { points, level, winner: level === 0 ? null : points > 0 ? 100 : 200 }
}

/** The team whose player was behind at 14 minutes and still finished ahead of the role opponent, in gold and in score. */
export function turnedBy(m: Pick<MatchAnalysis, 'players'>, l: LaneResult): 100 | 200 | null {
  if (!l.winner) return null
  const blue = m.players.find((p) => p.pid === l.blue), red = m.players.find((p) => p.pid === l.red)
  if (!blue || !red) return null
  const [late, early] = l.winner === 100 ? [red, blue] : [blue, red]
  return late.gold >= early.gold * 1.03 && late.score > early.score ? late.team as 100 | 200 : null
}

const DAMAGE_NORM: Record<Role, number> = { top: 0.23, jungle: 0.18, mid: 0.25, adc: 0.26, support: 0.1 }
const VISION_NORM: Record<Role, number> = { top: 0.8, jungle: 1.1, mid: 0.9, adc: 0.8, support: 2.4 }
type Part = 'kda' | 'kp' | 'damage' | 'economy' | 'vision' | 'objectives' | 'survival'
const WEIGHTS: Record<Role, Record<Part, number>> = {
  top: { kda: 0.2, kp: 0.1, damage: 0.18, economy: 0.24, vision: 0.05, objectives: 0.11, survival: 0.12 },
  jungle: { kda: 0.2, kp: 0.2, damage: 0.12, economy: 0.16, vision: 0.08, objectives: 0.14, survival: 0.1 },
  mid: { kda: 0.22, kp: 0.14, damage: 0.22, economy: 0.2, vision: 0.05, objectives: 0.05, survival: 0.12 },
  adc: { kda: 0.2, kp: 0.12, damage: 0.26, economy: 0.2, vision: 0.03, objectives: 0.07, survival: 0.12 },
  support: { kda: 0.22, kp: 0.25, damage: 0.07, economy: 0.08, vision: 0.24, objectives: 0.02, survival: 0.12 }
}

function scorePlayer(p: Player, opponent: Player | undefined, minutes: number, teamObjective: number): number {
  const role = p.role ?? 'mid'
  const goldLead = opponent ? (p.gold - opponent.gold) / (p.gold + opponent.gold) : 0
  const parts: Record<Part, number> = {
    kda: clamp((p.kills + p.assists) / Math.max(1, p.deaths) / 6),
    kp: clamp(p.kp / 0.75),
    damage: clamp(p.damageShare / ((p.role ? DAMAGE_NORM[role] : 0.2) * 1.5)),
    economy: clamp(0.5 + goldLead * 2.5),
    vision: p.role ? clamp(p.vision / minutes / (VISION_NORM[role] * 1.5)) : 0.5,
    objectives: teamObjective ? clamp(p.objectiveDamage / teamObjective / 0.4) : 0.5,
    survival: 1 - clamp(p.deaths / minutes / 0.4)
  }
  const sum = (Object.keys(parts) as Part[]).reduce((t, k) => t + parts[k] * WEIGHTS[role][k], 0)
  return Math.round(100 * clamp(sum + (p.win ? 0.06 : 0))) / 10
}

export function analyzeMatch(game: any, timeline: any, myPuuid: string): MatchAnalysis | null {
  const frames: any[] = timeline?.frames ?? []
  const events: any[] = frames.flatMap((f) => f.events ?? [])
  const minutes = Math.max(1, game.gameDuration / 60)
  const raw: any[] = game.participants
  const identity = new Map<number, any>(game.participantIdentities.map((i: any) => [i.participantId, i.player]))
  const me = raw.find((p) => identity.get(p.participantId)?.puuid === myPuuid)?.participantId
  if (!me) return null

  const hasRoles = game.mapId === 11 && raw.length === 10 && [100, 200].every((t) => raw.filter((p) => p.teamId === t).length === 5)
  const roles = new Map<number, Role>()
  if (hasRoles) for (const team of [100, 200]) {
    const side = raw.filter((p) => p.teamId === team)
    const least = Math.min(...side.map((p) => cs(p.stats)))
    assignRoles(side, (p, role) => roleFit(p, role, least)).forEach((role, i) => roles.set(side[i].participantId, role))
  }

  const kills = events.filter((e) => e.type === 'CHAMPION_KILL')
  const total = (team: number, get: (s: any) => number) =>
    raw.filter((p) => p.teamId === team).reduce((t, p) => t + get(p.stats), 0)

  const players: Player[] = raw.map((p) => {
    const s = p.stats
    const id = identity.get(p.participantId) ?? {}
    const pid = p.participantId
    return {
      pid, team: p.teamId, puuid: id.puuid ?? '', name: id.gameName || id.summonerName || '', tag: id.tagLine ?? '',
      championId: p.championId, role: roles.get(pid) ?? null, win: !!s.win, level: s.champLevel,
      kills: s.kills, deaths: s.deaths, assists: s.assists, cs: cs(s), gold: s.goldEarned,
      damage: s.totalDamageDealtToChampions, damageTaken: s.totalDamageTaken, objectiveDamage: s.damageDealtToObjectives ?? 0,
      vision: s.visionScore ?? 0, controlWards: s.visionWardsBoughtInGame ?? 0,
      wardsPlaced: s.wardsPlaced ?? 0, wardsKilled: s.wardsKilled ?? 0,
      items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6], spells: [p.spell1Id, p.spell2Id],
      keystone: s.perk0 ?? 0, subStyle: s.perkSubStyle ?? 0,
      kp: (s.kills + s.assists) / Math.max(1, total(p.teamId, (x) => x.kills)),
      damageShare: s.totalDamageDealtToChampions / Math.max(1, total(p.teamId, (x) => x.totalDamageDealtToChampions)),
      earlyDeaths: kills.filter((k) => k.victimId === pid && k.timestamp <= LANE_MINUTE * 60000).length,
      soloKills: kills.filter((k) => k.killerId === pid && !k.assistingParticipantIds?.length).length,
      at10: snapshot(frames, pid, 10), at14: snapshot(frames, pid, LANE_MINUTE), score: 0, badge: null
    }
  })

  const rival = (p: Player) => (p.role ? players.find((o) => o.role === p.role && o.team !== p.team) : undefined)
  for (const p of players) p.score = scorePlayer(p, rival(p), minutes, total(p.team, (s) => s.damageDealtToObjectives ?? 0))
  const remake = game.gameDuration < REMAKE_SECONDS
  if (!remake) {
    const top = (won: boolean) => players.filter((p) => p.win === won).sort((a, b) => b.score - a.score)[0]
    const mvp = top(true)
    const ace = top(false)
    if (mvp) mvp.badge = 'MVP'
    if (ace) ace.badge = 'ACE'
  }

  const lanes: LaneResult[] = []
  if (hasRoles && !remake) for (const role of ROLES) {
    const blue = players.find((p) => p.role === role && p.team === 100)
    const red = players.find((p) => p.role === role && p.team === 200)
    if (!blue?.at14 || !red?.at14) continue
    const goldDiff = blue.at14.gold - red.at14.gold
    const xpDiff = blue.at14.xp - red.at14.xp
    lanes.push({ role, blue: blue.pid, red: red.pid, minute: blue.at14.minute, goldDiff, xpDiff, csDiff: blue.at14.cs - red.at14.cs, ...judgeLane(role, goldDiff, xpDiff) })
  }

  const goldDiff = frames.map((f) => players.reduce((t, p) => {
    const gold = f.participantFrames?.[p.pid]?.totalGold ?? 0
    return t + (p.team === 100 ? gold : -gold)
  }, 0))

  const mine = players.find((p) => p.pid === me)!
  const result: MatchAnalysis = {
    gameId: game.gameId, queueId: game.queueId, mapId: game.mapId, createdAt: game.gameCreation, duration: game.gameDuration,
    remake, win: mine.win, me, players, lanes, goldDiff, deaths: findDeaths({ mapId: game.mapId, me, players }, timeline)
  }
  return result
}

const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString(locale())

const one = (x: number) => x.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const whole = (x: number) => x.toLocaleString(locale())

/** Pluses and minuses of one match. Worked out when shown, so they follow the chosen language. */
export function matchTips(m: MatchAnalysis): Tip[] {
  if (m.remake) return []
  const me = m.players.find((p) => p.pid === m.me)!
  const opp = me.role ? m.players.find((p) => p.role === me.role && p.team !== me.team) : undefined
  const minutes = Math.max(1, m.duration / 60)
  const lessVision = !!opp && me.vision < opp.vision * 0.75 && opp.vision - me.vision >= 6
  const lowDamage = !!opp && me.role !== 'support' && me.damage < opp.damage * 0.6
  const tips: Tip[] = []
  const good = (title: string, detail: string) => tips.push({ kind: 'good', title, detail })
  const bad = (title: string, detail: string, fix: string) => tips.push({ kind: 'bad', title, detail, fix })
  const side = me.team === 100 ? 1 : -1
  const team = m.players.filter((p) => p.team === me.team)

  const lane = m.lanes.find((l) => l.role === me.role)
  if (lane && lane.level >= 1) {
    const facts = tr(`${signed(lane.goldDiff * side)} злато и ${signed(lane.csDiff * side)} CS в ${lane.minute}-ата минута.`, `${signed(lane.goldDiff * side)} gold and ${signed(lane.csDiff * side)} CS at ${lane.minute} minutes.`)
    const turned = opp ? turnedBy(m, lane) : null
    const end = opp ? tr(`Накрая: ${signed(me.gold - opp.gold)} злато и ${signed(me.cs - opp.cs)} CS.`, `At the end: ${signed(me.gold - opp.gold)} gold and ${signed(me.cs - opp.cs)} CS.`) : ''
    const jungle = me.role === 'jungle'
    if (turned === me.team) good(tr('Обърна опонента си', 'You came back against your opponent'), `${facts} ${end}`)
    else if (turned) bad(tr('Опонентът те обърна', 'Your opponent came back'), `${facts} ${end}`, tr('С ранна преднина вземай кули и дракони, преди опонентът ти да си навакса.', 'With an early lead take towers and dragons before your opponent catches up.'))
    else if (lane.winner === me.team) good(lane.level >= 2 ? tr('Гапна опонента си', 'You gapped your opponent') : jungle ? tr('По-силно начало', 'Stronger start') : tr('Спечели лейна', 'You won lane'), facts)
    else bad(lane.level >= 2 ? tr('Опонентът те гапна', 'Your opponent gapped you') : jungle ? tr('По-слабо начало', 'Weaker start') : tr('Изгуби лейна', 'You lost lane'), facts, jungle ? tr('Прави пълен clear и gank-вай само лейн, който е готов.', 'Do a full clear and gank only lanes that are ready.') : tr('Щом изостанеш, спри размените, дръж вълната до кулата си и чакай джънглъра.', 'Once behind, stop trading, keep the wave at your tower and wait for your jungler.'))
  }
  if (opp?.at10 && opp.at14 && me.at10 && me.at14) {
    const at10 = me.at10.gold - opp.at10.gold
    const at14 = me.at14.gold - opp.at14.gold
    if (at10 >= 300 && at14 <= -200) bad(tr('Изпусна преднината на лейна', 'You gave up your lane lead'), tr(`От ${signed(at10)} злато в 10-ата минута до ${signed(at14)} в 14-ата.`, `From ${signed(at10)} gold at 10 minutes to ${signed(at14)} at 14.`), tr('С преднина първо се върни и купи предмет, после търси следващото убийство.', 'With a lead, recall and buy first, then look for the next kill.'))
  }

  if (me.role && me.earlyDeaths >= 3) bad(tr('Много ранни смърти', 'Many early deaths'), tr(`${me.earlyDeaths} смърти до 14-ата минута.`, `${me.earlyDeaths} deaths before 14 minutes.`), tr('След първата смърт играй по-назад, докато си върнеш нивото и предмета.', 'After the first death play further back until you recover your level and item.'))
  else if (me.role && me.earlyDeaths === 0 && minutes > 14) good(tr('Чиста ранна игра', 'Clean early game'), tr('Нито една смърт до 14-ата минута.', 'No deaths before 14 minutes.'))
  if (me.deaths >= 10 && me.earlyDeaths < 3) bad(tr('Твърде много смърти', 'Too many deaths'), tr(`${me.deaths} смърти, по една на ${one(minutes / me.deaths)} минути.`, `${me.deaths} deaths, one every ${one(minutes / me.deaths)} minutes.`), tr('След 20-ата минута не ходи сам там, където отборът ти няма виждане.', 'After 20 minutes don\'t go alone where your team has no vision.'))
  else if (me.deaths <= 3 && minutes > 20) good(tr('Трудно те убиват', 'Hard to kill'), tr(`Само ${me.deaths} ${me.deaths === 1 ? 'смърт' : 'смърти'} за целия мач.`, `Only ${me.deaths} ${me.deaths === 1 ? 'death' : 'deaths'} in the whole game.`))

  if (opp && me.role !== 'support') {
    const mine = me.cs / minutes
    const theirs = opp.cs / minutes
    const facts = tr(`${one(mine)} CS/мин срещу ${one(theirs)} на опонента ти.`, `${one(mine)} CS/min against your opponent's ${one(theirs)}.`)
    if (mine - theirs <= -1) bad(tr('Изостана във фарма', 'Behind in farm'), facts, tr('Между битките прибирай най-близката вълна или лагер, вместо да чакаш отбора.', 'Between fights take the closest wave or camp instead of waiting for the team.'))
    else if (mine - theirs >= 1) good(tr('По-добър фарм', 'Better farm'), facts)
  }
  if (me.soloKills >= 2) good(tr('Печелиш дуелите', 'You win your duels'), tr(`${me.soloKills} убийства без чужда помощ.`, `${me.soloKills} kills without any help.`))
  if (me.role && me.role !== 'support' && team.every((p) => p === me || p.damage < me.damage)) good(tr('Най-много щети в отбора', 'Most damage on the team'), tr(`${Math.round(me.damageShare * 100)}% от щетите са твои.`, `${Math.round(me.damageShare * 100)}% of the damage is yours.`))
  else if (opp && lowDamage) bad(tr('Малко щети', 'Low damage'), tr(`${whole(me.damage)} срещу ${whole(opp.damage)} на опонента ти.`, `${whole(me.damage)} against your opponent's ${whole(opp.damage)}.`), tr('Влизай в битката заедно с отбора и удряй най-близката безопасна цел.', 'Join the fight with your team and hit the closest safe target.'))

  if (me.role) {
    if (me.kp < 0.4 && minutes > 18) bad(tr('Ниско участие в убийствата', 'Low kill participation'), tr(`Участва в ${Math.round(me.kp * 100)}% от убийствата на отбора.`, `You took part in ${Math.round(me.kp * 100)}% of your team's kills.`), tr('Тръгвай към дракон и барон 40 секунди преди да се появят.', 'Head to dragon and Baron 40 seconds before they spawn.'))
    else if (me.kp >= 0.65) good(tr('Беше навсякъде', 'You were everywhere'), tr(`Участва в ${Math.round(me.kp * 100)}% от убийствата на отбора.`, `You took part in ${Math.round(me.kp * 100)}% of your team's kills.`))

    if (opp && lessVision) bad(tr('По-слабо виждане', 'Less vision'), tr(`Vision score ${me.vision} срещу ${opp.vision} на опонента ти.`, `Vision score ${me.vision} against your opponent's ${opp.vision}.`), tr('Слагай ward при всяко зареждане на trinket-а, най-добре преди обект.', 'Place a ward every time your trinket is up, best before an objective.'))
    else if (opp && me.vision > opp.vision * 1.3 && me.vision - opp.vision >= 6) good(tr('По-добро виждане', 'Better vision'), tr(`Vision score ${me.vision} срещу ${opp.vision} на опонента ти.`, `Vision score ${me.vision} against your opponent's ${opp.vision}.`))
    if (me.controlWards === 0 && minutes > 20) bad(tr('Нито един Control Ward', 'No Control Wards'), tr('За 75 злато пази дракона или джунглата ти.', 'For 75 gold it guards the dragon or your jungle.'), tr('Купувай по един при всяко второ връщане.', 'Buy one on every second recall.'))
  }

  const lead = m.goldDiff.map((g) => g * side)
  const max = Math.max(0, ...lead)
  const min = Math.min(0, ...lead)
  if (!m.win && max >= 3000) bad(tr('Изпуснато предимство', 'Thrown lead'), tr(`Отборът водеше с ${signed(max).slice(1)} злато в ${lead.indexOf(max)}-ата минута и загуби.`, `Your team led by ${signed(max).slice(1)} gold at ${lead.indexOf(max)} minutes and lost.`), tr('С преднина играйте за кули и дракони, не за още убийства.', 'With a lead play for towers and dragons, not for more kills.'))
  if (m.win && min <= -3000) good(tr('Обрат', 'Comeback'), tr(`Отборът изоставаше с ${signed(-min).slice(1)} злато в ${lead.indexOf(min)}-ата минута и спечели.`, `Your team was ${signed(-min).slice(1)} gold behind at ${lead.indexOf(min)} minutes and won.`))

  // Even a bad game has something to build on: the strongest place within the team.
  if (!tips.some((t) => t.kind === 'good')) {
    const areas: [string, (p: Player) => number][] = [
      [tr('щети', 'damage'), (p) => p.damage], [tr('участие в убийствата', 'kill participation'), (p) => p.kp], ['vision score', (p) => p.vision], [tr('убийства', 'kills'), (p) => p.kills], [tr('щети по обекти', 'objective damage'), (p) => p.objectiveDamage]
    ]
    const open = areas.filter(([l]) => !(l === 'vision score' && lessVision) && !(l === areas[0][0] && lowDamage))
    const [label, place] = open.map(([l, get]) => [l, team.filter((p) => get(p) > get(me)).length + 1] as const).sort((a, b) => a[1] - b[1])[0]
    if (place <= 2) good(tr('Има върху какво да стъпиш', 'Something to build on'), tr(`${place === 1 ? 'Първи' : 'Втори'} в отбора по ${label}.`, `${place === 1 ? 'First' : 'Second'} on the team in ${label}.`))
  }
  return tips
}
