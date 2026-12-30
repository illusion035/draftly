import { tr } from '../../../shared/i18n'
import { createContext, useContext, useId, useMemo, useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { matchTips, turnedBy } from '../../../shared/analysis'
import { afterLine } from '../../../shared/coach'
import type { SmurfReport } from '../../../shared/smurf'
import type { LaneResult, MatchAnalysis, Player, Tip } from '../../../shared/types'
import { kda, ago, clock, num, pct, queueName, rankName, ROLE_NAME, signed, useStore } from '../data'
import { matchStory, type LaneMatchup, type TeamCompare } from '../../../shared/team'
import { ChampButton, CounterIcons } from '../ui/Counters'
import { TeamPanel, useCompare } from '../ui/Teams'
import { SmurfPanel, useSmurfs, type Suspect } from '../ui/Smurf'
import { PlayerName } from '../ui/Players'
import { MatchDeathsPanel } from '../ui/Deaths'
import { Art, useAmbient } from '../ui/ambient'
import { Champ, Empty, Item, Panel, Rune, Segmented, Spell } from '../ui/parts'

/** False when the match is seen from another player's side, so nothing says "you". */
const Own = createContext(true)

const mine = (m: MatchAnalysis) => m.players.find((p) => p.pid === m.me)!
const result = (m: MatchAnalysis) => (m.remake ? tr('Римейк', 'Remake') : m.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss'))

type Tab = 'review' | 'teams' | 'flow'
type Queue = 'all' | 'solo' | 'flex' | 'aram'
const QUEUE: Record<Queue, (m: MatchAnalysis) => boolean> = { all: () => true, solo: (m) => m.queueId === 420, flex: (m) => m.queueId === 440, aram: (m) => m.mapId === 12 }

export function MatchesScreen({ selected, select }: { selected: number | null; select: (id: number) => void }) {
  const { matches, app } = useStore()
  const [tab, setTab] = useState<Tab>('review')
  const [queue, setQueue] = useState<Queue>('all')
  const list = matches.items.filter(QUEUE[queue])
  // A match opened from elsewhere is shown whatever the filter says.
  const current = matches.items.find((m) => m.gameId === selected) ?? list[0]
  if (!matches.items.length) return <div className="page"><Empty title={matches.loading ? tr('Анализирам мачовете ти', 'Analysing your matches') : app.connected ? tr('Още няма мачове', 'No matches yet') : tr('Отвори League клиента', 'Open the League client')}>{matches.error}</Empty></div>
  return (
    <div className="split">
      <div className="match-side">
        <Segmented label={tr('Опашка', 'Queue')} value={queue} onChange={setQueue} options={[{ value: 'all', label: tr('Всички', 'All') }, { value: 'solo', label: 'Solo' }, { value: 'flex', label: 'Flex' }, { value: 'aram', label: 'ARAM' }]} />
        <div className="match-list" role="list" aria-label={tr('Мачове', 'Matches')}>
          {list.map((m) => <Row key={m.gameId} m={m} active={m === current} onClick={() => select(m.gameId)} />)}
          {!list.length && <p className="muted pad">{tr('Няма мачове с този филтър', 'No matches with this filter')}</p>}
          {!matches.exhausted && <button className="btn wide" disabled={matches.loading} onClick={() => void window.draftly.loadMoreMatches()}>{matches.loading ? tr('Зареждам…', 'Loading…') : tr('Зареди още', 'Load more')}</button>}
          {matches.error && <p className="muted pad">{matches.error}</p>}
        </div>
      </div>
      {current ? <Detail key={current.gameId} m={current} tab={tab} setTab={setTab} /> : <span />}
    </div>
  )
}

function laneWord(m: MatchAnalysis): { text: string; cls: string } | null {
  const me = mine(m)
  const lane = m.lanes.find((l) => l.role === me.role)
  if (!lane) return null
  const jungle = me.role === 'jungle'
  if (!lane.winner) return { text: jungle ? tr('равно начало', 'even start') : tr('равен лейн', 'even lane'), cls: '' }
  const turned = turnedBy(m, lane)
  if (turned) return turned === me.team ? { text: tr('обърна го', 'came back'), cls: 't-pos' } : { text: tr('обърна те', 'lost the lead'), cls: 't-neg' }
  const won = lane.winner === me.team
  return { text: lane.level >= 2 ? (won ? tr('гапна го', 'gapped them') : tr('гапнат си', 'got gapped')) : jungle ? (won ? tr('силно начало', 'strong start') : tr('слабо начало', 'weak start')) : won ? tr('спечелен лейн', 'won lane') : tr('изгубен лейн', 'lost lane'), cls: won ? 't-pos' : 't-neg' }
}

function Row({ m, active, onClick }: { m: MatchAnalysis; active: boolean; onClick: () => void }) {
  const me = mine(m)
  const lane = laneWord(m)
  return (
    <div role="listitem">
      <button className={`match-row ${m.remake ? '' : m.win ? 'w' : 'l'}`} aria-current={active || undefined} onClick={onClick}>
        <Champ id={me.championId} size={44} />
        <span><b>{result(m)}</b><small title={queueName(m.queueId)}>{m.queueId === 420 ? '' : queueName(m.queueId) + ' · '}{ago(m.createdAt)}</small></span>
        <span className="r"><b>{me.kills}/{me.deaths}/{me.assists}</b><small>{kda(me)}</small><small className={lane?.cls}>{lane?.text ?? clock(m.duration)}</small></span>
        <strong className="disp" title={tr('Оценка от 10', 'Score out of 10')}>{num(me.score, 1)}</strong>
      </button>
    </div>
  )
}

function Detail({ m, tab, setTab }: { m: MatchAnalysis; tab: Tab; setTab: (t: Tab) => void }) {
  const me = mine(m)
  const { champion } = useStore()
  const others = useMemo<Suspect[]>(() => m.players.filter((p) => p.pid !== m.me).map((p) => ({
    puuid: p.puuid, championId: p.championId, ally: p.team === me.team, role: p.role, name: p.name, game: m.remake ? undefined : p
  })), [m])
  const reports = useSmurfs(others)
  const smurfs = m.players.filter((p) => (reports.get(p.puuid)?.percent ?? 0) >= 60).sort((a, b) => reports.get(b.puuid)!.percent - reports.get(a.puuid)!.percent)
  const teams = useCompare(m)
  const tips = useMemo(() => matchTips(m), [m])
  const place = [...m.players].sort((a, b) => b.score - a.score).findIndex((p) => p.pid === me.pid) + 1
  useAmbient(me.championId)
  const tabs: { value: Tab; label: string }[] = [{ value: 'review', label: tr('Разбор', 'Review') }, { value: 'teams', label: tr('Отбори', 'Teams') }, ...(m.goldDiff.length > 3 ? [{ value: 'flow' as Tab, label: tr('Ход на мача', 'How it went') }] : [])]
  const now = tabs.some((t) => t.value === tab) ? tab : 'review'
  return (
    <div className="page detail">
      <header className={`match-head ${m.remake ? '' : m.win ? 'w' : 'l'}`}>
        <Art id={me.championId} />
        <h1>{result(m)}</h1>
        <p>{champion(me.championId)?.name}, {me.kills}/{me.deaths}/{me.assists} ({kda(me)}) · {queueName(m.queueId)} · {clock(m.duration)} · {ago(m.createdAt)}</p>
        <p className="after">{afterLine(m, (id) => champion(id)?.name ?? '', smurfs)}</p>
        <div className="place"><strong className="disp">{num(me.score, 1)}</strong>{me.badge && <Badge p={me} />}<small>{tr(`${place}-о място от ${m.players.length}`, `${place}${['', 'st', 'nd', 'rd'][place] ?? 'th'} of ${m.players.length}`)}</small></div>
      </header>
      <Segmented label={tr('Изглед', 'View')} value={now} onChange={setTab} options={tabs} />
      {now === 'review' && <>
        {tips.length > 0 && <div className="cols plusminus">
          <Panel title={tr('Какво направи добре', 'What you did well')}><Tips list={tips.filter((t) => t.kind === 'good')} none={tr('Този път няма ясни плюсове.', 'No clear pluses this time.')} /></Panel>
          <Panel title={tr('Какво да поправиш', 'What to fix')}><Tips list={tips.filter((t) => t.kind === 'bad')} none={tr('Няма какво да ти кажа. Чиста игра.', 'Nothing to point out. Clean game.')} /></Panel>
        </div>}
        <MatchDeathsPanel m={m} />
        {m.lanes.length > 0 && <Panel title={tr('Кой кого гапна', 'Who gapped who')} aside={<span className="muted">{tr(`в ${m.lanes[0].minute}-ата минута и накрая`, `at ${m.lanes[0].minute} minutes and at the end`)}</span>}>
          <div className="lanes">{m.lanes.map((l) => <Lane key={l.role} m={m} l={l} matchup={teams?.lanes.find((x) => x.role === l.role)} />)}</div>
        </Panel>}
      </>}
      {now === 'teams' && <>
        <Best m={m} team={me.team} titles={[tr('Най-добър при вас', 'Best on your team'), tr('Най-добър при враговете', 'Best on the enemy team')]} />
        <Team m={m} team={me.team} title={tr('Твоят отбор', 'Your team')} reports={reports} />
        <Team m={m} team={me.team === 100 ? 200 : 100} title={tr('Вражеският отбор', 'Enemy team')} reports={reports} />
        {!m.remake && <Totals m={m} />}
        {!m.remake && <SmurfPanel list={others} reports={reports} myRole={me.role} />}
      </>}
      {now === 'flow' && <>
        <FlowPanel m={m} teams={teams} />
        {teams && <TeamPanel t={teams} myChampion={me.championId} after />}
      </>}
    </div>
  )
}

/** Another player's match: lanes, gold and both teams. */
export function MatchBoard({ m, name }: { m: MatchAnalysis; name: string }) {
  const me = mine(m)
  const none = useMemo(() => new Map<string, SmurfReport>(), [])
  return (
    <Own value={false}>
      {m.lanes.length > 0 && <Panel title={tr('Кой кого гапна', 'Who gapped who')} aside={<span className="muted">{tr(`отборът на ${name} е вляво`, `${name}'s team is on the left`)}</span>}>
        <div className="lanes">{m.lanes.map((l) => <Lane key={l.role} m={m} l={l} />)}</div>
      </Panel>}
      {m.goldDiff.length > 3 && <Panel title={tr(`Злато: отборът на ${name} срещу другия`, `Gold: ${name}'s team against the other`)}><GoldChart values={m.goldDiff.map((g) => (me.team === 100 ? g : -g))} /></Panel>}
      <Best m={m} team={me.team} titles={[tr(`Най-добър в отбора на ${name}`, `Best on ${name}'s team`), tr('Най-добър в другия отбор', 'Best on the other team')]} />
      <Team m={m} team={me.team} title={tr(`Отборът на ${name}`, `${name}'s team`)} reports={none} />
      <Team m={m} team={me.team === 100 ? 200 : 100} title={tr('Другият отбор', 'The other team')} reports={none} />
    </Own>
  )
}

const Tips = ({ list, none }: { list: Tip[]; none: string }) => !list.length ? <p className="muted">{none}</p> : (
  <ul className="tips">{list.map((t) => (
    <li key={t.title} className={t.kind}>{t.kind === 'good' ? <ThumbsUp size={17} aria-hidden="true" /> : <ThumbsDown size={17} aria-hidden="true" />}
      <div><h3>{t.title}</h3><p>{t.detail}</p>{t.fix && <p className="fix"><b>{tr('По-добре:', 'Do better:')}</b> {t.fix}</p>}</div></li>
  ))}</ul>
)

const Badge = ({ p }: { p: Player }) => p.badge === 'MVP'
  ? <em className="badge" title={tr('Най-добър в победилия отбор', 'Best on the winning team')}>MVP</em>
  : <em className="badge svp" title={tr('Най-добър в загубилия отбор', 'Best on the losing team')}>SVP</em>

/** The best player of each team side by side. */
function Best({ m, team, titles }: { m: MatchAnalysis; team: number; titles: [string, string] }) {
  const { app } = useStore()
  const best = m.players.filter((p) => p.badge).sort((a, b) => Number(b.team === team) - Number(a.team === team))
  if (!best.length) return null
  return (
    <div className="best">{best.map((p) => (
      <section key={p.pid} className="panel">
        <ChampButton id={p.championId} role={p.role} size={56} />
        <span className="best-name">
          <small>{titles[p.team === team ? 0 : 1]}</small>
          {p.puuid === app.profile?.puuid ? <b>{tr('Ти', 'You')}</b> : <PlayerName puuid={p.puuid} title={p.name + (p.tag ? '#' + p.tag : '')}>{p.name || tr('Неизвестен', 'Unknown')}</PlayerName>}
          <small>{p.kills}/{p.deaths}/{p.assists} · {kda(p)}</small>
        </span>
        <span className="best-score"><strong className="disp">{num(p.score, 1)}</strong><Badge p={p} /></span>
      </section>))}</div>
  )
}

/** Odds or gold, minute by minute, and where the game turned. */
function FlowPanel({ m, teams }: { m: MatchAnalysis; teams: TeamCompare | null }) {
  const s = useMemo(() => matchStory(m, teams?.chance), [m, teams])
  const [view, setView] = useState<'chance' | 'gold'>('chance')
  const gold = <GoldChart values={m.goldDiff.map((g) => (mine(m).team === 100 ? g : -g))} />
  if (!s) return <Panel title={tr('Злато: твоят отбор срещу врага', 'Gold: your team against the enemy')}>{gold}</Panel>
  const p = (x: number) => `${Math.round(x * 100)}%`
  const verdict = m.win
    ? s.worst.chance <= 0.35 ? tr(`Обърнахте мача: в минута ${s.worst.minute} имахте само ${p(s.worst.chance)} шанс.`, `You turned it around: at minute ${s.worst.minute} you had only a ${p(s.worst.chance)} chance.`) : tr(`По-големият шанс беше ваш и го използвахте. Най-много: ${p(s.best.chance)} в минута ${s.best.minute}.`, `You had the better odds and used them. Peak: ${p(s.best.chance)} at minute ${s.best.minute}.`)
    : s.best.chance >= 0.65 ? tr(`Този мач беше ваш: в минута ${s.best.minute} имахте ${p(s.best.chance)} шанс.`, `This one was yours: at minute ${s.best.minute} you had a ${p(s.best.chance)} chance.`) : tr(`Врагът имаше по-големия шанс. Най-близо бяхте в минута ${s.best.minute} с ${p(s.best.chance)}.`, `The enemy had the better odds. Your best was ${p(s.best.chance)} at minute ${s.best.minute}.`)
  return (
    <Panel title={tr('Кой имаше по-голям шанс за победа', 'Who had the better chance to win')} aside={<Segmented label={tr('Графика', 'Chart')} value={view} onChange={setView} options={[{ value: 'chance', label: tr('Шанс', 'Chance') }, { value: 'gold', label: tr('Злато', 'Gold') }]} />}>
      <div className="story">
        <p>{verdict}{s.turn && ` ${s.turn.change > 0 ? tr(`Най-силното ви време: минути ${s.turn.from}–${s.turn.to}, от ${p(s.curve[s.turn.from])} до ${p(s.curve[s.turn.to])}.`, `Your best stretch: minutes ${s.turn.from}–${s.turn.to}, from ${p(s.curve[s.turn.from])} to ${p(s.curve[s.turn.to])}.`) : tr(`${m.win ? 'Най-трудното ви време беше' : 'Мачът се обърна срещу вас'} в минути ${s.turn.from}–${s.turn.to}: от ${p(s.curve[s.turn.from])} на ${p(s.curve[s.turn.to])}.`, `${m.win ? 'Your hardest stretch was' : 'It turned against you in'} minutes ${s.turn.from}–${s.turn.to}: from ${p(s.curve[s.turn.from])} to ${p(s.curve[s.turn.to])}.`)}`}</p>
        {view === 'gold' ? gold : <GoldChart values={s.curve.map((x) => (x - 0.5) * 100)} chance />}
      </div>
    </Panel>
  )
}

function Totals({ m }: { m: MatchAnalysis }) {
  const team = mine(m).team
  const sum = (own: boolean, f: (p: Player) => number) => m.players.filter((p) => (p.team === team) === own).reduce((t, p) => t + f(p), 0)
  const rows: [string, (p: Player) => number][] = [
    [tr('Убийства', 'Kills'), (p) => p.kills], [tr('Злато', 'Gold'), (p) => p.gold], [tr('Щети по герои', 'Champion damage'), (p) => p.damage], [tr('Щети по обекти', 'Objective damage'), (p) => p.objectiveDamage],
    ['CS', (p) => p.cs], ['Vision score', (p) => p.vision], ['Control Wards', (p) => p.controlWards]
  ]
  return (
    <Panel title={tr('Отборите в числа', 'Teams in numbers')} aside={<span className="muted">{tr('вие вляво, те вдясно', 'you on the left, them on the right')}</span>}>
      <div className="totals">{rows.map(([label, f]) => {
        const a = sum(true, f), b = sum(false, f), max = Math.max(a, b, 1)
        return <div key={label}><b>{num(a)}</b><i aria-hidden="true"><u className={'pos' + (a < b ? ' less' : '')} style={{ width: `${(a / max) * 100}%` }} /></i><span>{label}</span><i aria-hidden="true"><u className={'neg' + (b < a ? ' less' : '')} style={{ width: `${(b / max) * 100}%` }} /></i><b>{num(b)}</b></div>
      })}</div>
    </Panel>
  )
}

function Lane({ m, l, matchup }: { m: MatchAnalysis; l: LaneResult; matchup?: LaneMatchup }) {
  const { champion } = useStore()
  const you = useContext(Own) ? m.me : 0
  const me = mine(m)
  const side = me.team === 100 ? 1 : -1
  const left = m.players.find((p) => p.pid === (side === 1 ? l.blue : l.red))!
  const right = m.players.find((p) => p.pid === (side === 1 ? l.red : l.blue))!
  const points = l.points * side
  const name = (p: Player) => (p.pid === you ? tr('Ти', 'You') : champion(p.championId)?.name ?? '')
  const winner = points > 0 ? left : right
  const loser = points > 0 ? right : left
  const verb = winner.pid === you ? ['', tr('водиш на', 'beat'), tr('гапна', 'gapped'), tr('размаза', 'smashed')] : ['', tr('води на', 'beat'), tr('гапна', 'gapped'), tr('размаза', 'smashed')]
  const loserName = loser.pid === you ? tr('теб', 'you') : name(loser)
  // Behind at 14 minutes but ahead at the end: the early state alone would call the wrong player the loser.
  const turned = turnedBy(m, l) !== null
  const comeback = loser.pid === you ? tr(`Ти обърна ${name(winner)}`, `You came back against ${name(winner)}`) : winner.pid === you ? tr(`${name(loser)} те обърна`, `${name(loser)} came back against you`) : tr(`${name(loser)} обърна ${name(winner)}`, `${name(loser)} came back against ${name(winner)}`)
  const verdict = turned ? comeback : l.level === 0 ? l.role === 'jungle' ? tr('Равно начало', 'Even start') : tr('Равен лейн', 'Even lane') : `${name(winner)} ${verb[l.level]} ${l.level === 1 && loser.pid === you ? tr('теб', 'you') : loserName}`
  const rate = matchup?.winRate ?? null
  // The lane was won by the side that statistics gave less.
  const against = !turned && rate !== null && l.level > 0 && (points > 0 ? rate <= 0.485 : rate >= 0.515)
  const w = Math.min(50, (Math.abs(points) / 5000) * 50)
  const cls = l.level === 0 || turned ? 'mid' : points > 0 ? 'pos' : 'neg'
  return (
    <div className={'lane' + (me.role === l.role ? ' me' : '')}>
      <span className="lane-role">{ROLE_NAME[l.role]}</span>
      <ChampButton id={left.championId} role={l.role} size={44} dim={!turned && l.level >= 2 && points < 0} />
      <div className="lane-mid">
        <b className={l.level === 0 ? 'muted' : ''}>{verdict}{against && tr(' въпреки контра пика', ' despite the counter pick')}</b>
        <span className="tug" aria-hidden="true"><i className={cls} style={{ width: `${w}%`, [points >= 0 ? 'left' : 'right']: '50%' }} /></span>
        <small>{tr(`${l.minute} мин:`, `${l.minute} min:`)} {signed(l.goldDiff * side)} {tr('злато', 'gold')} · {signed(l.csDiff * side)} CS · {signed(l.xpDiff * side)} XP{rate !== null && ` · ${tr('по герои', 'by champions')} ${pct(rate, 1)}`}</small>
        <small className={turned ? 'lane-end' : ''}>{tr('накрая:', 'end:')} {signed(left.gold - right.gold)} {tr('злато', 'gold')} · {signed(left.cs - right.cs)} CS</small>
        {you > 0 && me.role === l.role && l.level > 0 && points < 0 && !turned && <small className="next-time">{tr('Следващия път срещу него:', 'Next time against it:')} <CounterIcons id={right.championId} role={l.role} count={4} /></small>}
      </div>
      <ChampButton id={right.championId} role={l.role} size={44} dim={!turned && l.level >= 2 && points > 0} />
    </div>
  )
}

/** Gold difference, or with `chance` the odds as points above or below 50%. */
function GoldChart({ values, chance }: { values: number[]; chance?: boolean }) {
  const id = useId()
  const [hover, setHover] = useState<number | null>(null)
  const W = 800, H = 190, L = 48, B = 22, T = 10
  const max = chance ? 50 : Math.max(1000, ...values.map(Math.abs))
  const x = (i: number) => L + (i / (values.length - 1)) * (W - L - 8)
  const y = (v: number) => T + (1 - (v / max + 1) / 2) * (H - T - B)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const area = `${line}L${x(values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`
  const k = (v: number) => (chance ? `${Math.round(v + 50)}%` : signed(v / 1000, 1) + 'k')
  return (
    <div className="gold">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chance ? tr(`Шанс за победа по минути. Накрая: ${k(values.at(-1)!)}`, `Chance to win by minute. At the end: ${k(values.at(-1)!)}`) : tr(`Разлика в златото по минути. Накрая: ${signed(values.at(-1)!)}`, `Gold difference by minute. At the end: ${signed(values.at(-1)!)}`)}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const i = Math.round((((e.clientX - r.left) / r.width) * W - L) / (W - L - 8) * (values.length - 1))
          setHover(Math.max(0, Math.min(values.length - 1, i)))
        }}>
        <clipPath id={id + 'up'}><rect x="0" y="0" width={W} height={y(0)} /></clipPath>
        <clipPath id={id + 'down'}><rect x="0" y={y(0)} width={W} height={H} /></clipPath>
        {[max, 0, -max].map((v) => <g key={v}><line x1={L} x2={W - 8} y1={y(v)} y2={y(v)} className={v ? 'grid' : 'zero'} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v || chance ? k(v) : '0'}</text></g>)}
        {values.map((_, i) => i % 5 === 0 && <text key={i} x={x(i)} y={H - 4} textAnchor="middle">{i}</text>)}
        <g clipPath={`url(#${id}up)`}><path d={area} className="a-pos" /><path d={line} className="l-pos" /></g>
        <g clipPath={`url(#${id}down)`}><path d={area} className="a-neg" /><path d={line} className="l-neg" /></g>
        {hover !== null && <g><line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cross" /><circle cx={x(hover)} cy={y(values[hover])} r="5" className={values[hover] >= 0 ? 'd-pos' : 'd-neg'} /></g>}
      </svg>
      <p>{hover === null ? tr('Посочи графиката, за да видиш всяка минута.', 'Point at the chart to see each minute.') : <>{tr('Минута', 'Minute')} {hover}: <b>{chance ? k(values[hover]) : `${signed(values[hover])} ${tr('злато', 'gold')}`}</b></>}</p>
    </div>
  )
}

function Team({ m, team, title, reports }: { m: MatchAnalysis; team: number; title: string; reports: Map<string, SmurfReport> }) {
  const { champion, scout } = useStore()
  const list = m.players.filter((p) => p.team === team)
  const order = ['top', 'jungle', 'mid', 'adc', 'support']
  list.sort((a, b) => order.indexOf(a.role ?? '') - order.indexOf(b.role ?? ''))
  const own = useStore().app.profile
  const maxDamage = Math.max(...m.players.map((p) => p.damage))
  const k = list.reduce((t, p) => t + p.kills, 0)
  return (
    <Panel title={title} aside={<span className="muted">{k} {tr('убийства', 'kills')} · {num(list.reduce((t, p) => t + p.gold, 0))} {tr('злато', 'gold')}</span>}>
      <table className="table board">
        <thead><tr><th>{tr('Играч', 'Player')}</th><th className="r">{tr('Оценка', 'Score')}</th><th className="r">KDA</th><th>{tr('Щети', 'Damage')}</th><th className="r">CS</th><th className="r" title="Vision score">Vision</th><th>{tr('Предмети', 'Items')}</th></tr></thead>
        <tbody>{list.map((p) => {
          const r = scout[p.puuid]?.rank ?? (p.puuid === own?.puuid ? own.solo : null)
          const smurf = reports.get(p.puuid)?.percent ?? 0
          return (
            <tr key={p.pid} className={p.pid === m.me ? 'me' : ''}>
              <td><span className="who">
                <ChampButton id={p.championId} role={p.role} size={38} />
                <span className="mini"><Spell id={p.spells[0]} size={18} /><Spell id={p.spells[1]} size={18} /></span>
                <span className="mini"><Rune id={p.keystone} size={18} /><Rune id={p.subStyle} size={16} /></span>
                <span className="names"><PlayerName puuid={p.puuid} title={p.name + (p.tag ? '#' + p.tag : '')}>{p.name || tr('Неизвестен', 'Unknown')}</PlayerName><small>{smurf >= 60 && <em className="smurf-tag">{smurf}% {tr('смърф', 'smurf')}</em>}{champion(p.championId)?.name}{r ? ` · ${rankName(r)}` : ''}</small></span>
              </span></td>
              <td className="r score"><b>{num(p.score, 1)}</b>{p.badge && <Badge p={p} />}</td>
              <td className="r"><b>{p.kills}/{p.deaths}/{p.assists}</b><small>{kda(p)}</small><small>{pct(p.kp)} {tr('участие', 'KP')}</small></td>
              <td><span className="dmg"><span>{num(p.damage)}</span><i><b style={{ width: `${(p.damage / maxDamage) * 100}%` }} /></i></span></td>
              <td className="r"><b>{p.cs}</b><small>{num(p.cs / (m.duration / 60), 1)}{tr('/мин', '/min')}</small></td>
              <td className="r">{p.vision}</td>
              <td><span className="items">{p.items.map((id, i) => <Item key={i} id={id} size={24} />)}</span></td>
            </tr>
          )
        })}</tbody>
      </table>
    </Panel>
  )
}
