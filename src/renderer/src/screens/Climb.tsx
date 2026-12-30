import { tr, locale } from '../../../shared/i18n'
import { useId, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { championPool, forecast, habits, roleSpread, threats, type Verdict } from '../../../shared/climb'
import { buildInsights, MIN_GAMES, type Metric } from '../../../shared/insights'
import { absoluteLp, lpName } from '../../../shared/session'
import { ROLES, type LpPoint, type MatchAnalysis, type Role } from '../../../shared/types'
import { games, kda, num, pct, rankName, ROLE_NAME, signed, useStore } from '../data'
import { ChampButton, CounterIcons } from '../ui/Counters'
import { DeathsPanel } from '../ui/Deaths'
import { useNav } from '../ui/nav'
import { Edge, Empty, Panel, Segmented, Stat } from '../ui/parts'
import { RankRing } from '../ui/Rank'

type QueueFilter = 'rift' | 'solo' | 'flex'
type RoleFilter = 'all' | Role
const show = (m: Metric, v: number) => (m.format === 'percent' ? pct(v) : m.format === 'gold' ? num(v) : num(v, 1))

/** The one place about getting better: where I am, what holds me back, what to play and what to ban. */
export function ClimbScreen() {
  const { app, matches } = useStore()
  const [queue, setQueue] = useState<QueueFilter>('rift')
  const [role, setRole] = useState<RoleFilter>('all')
  const list = useMemo(() => matches.items.filter((m) =>
    !m.remake && m.mapId === 11 && (queue === 'rift' || m.queueId === (queue === 'solo' ? 420 : 440)) &&
    (role === 'all' || m.players.find((p) => p.pid === m.me)?.role === role)), [matches.items, queue, role])
  const x = useMemo(() => buildInsights(list), [list])
  const p = app.profile
  if (!p) return <div className="page"><Empty title={tr('Отвори League клиента', 'Open the League client')}>{tr('Щом влезеш в акаунта си, тук ще се появи пътят ти до следващата дивизия.', 'Once you log in, your way to the next division shows up here.')}</Empty></div>
  return (
    <div className="page">
      <div className="cols climb-top">
        <Way all={matches.items} />
        <Panel title={tr('Твоето LP', 'Your LP')}><LpChart points={app.lpHistory} /></Panel>
      </div>
      <Rates all={matches.items} />
      <div className="filters">
        <Segmented label={tr('Опашка', 'Queue')} value={queue} onChange={setQueue} options={[{ value: 'rift', label: tr('Всички', 'All') }, { value: 'solo', label: 'Solo/Duo' }, { value: 'flex', label: 'Flex' }]} />
        <Segmented label={tr('Роля', 'Role')} value={role} onChange={setRole} options={[{ value: 'all', label: tr('Всички роли', 'All roles') }, ...ROLES.map((r) => ({ value: r, label: ROLE_NAME[r] }))]} />
        <span className="muted" role="status">{matches.loading ? tr(`Анализирам мачове… ${matches.items.length}`, `Analysing matches… ${matches.items.length}`) : matches.error}</span>
      </div>
      {!x.games ? <Empty title={matches.loading ? tr('Анализирам мачовете ти', 'Analysing your matches') : tr('Няма мачове с този филтър', 'No matches with this filter')} /> : <>
        <section className="summary panel">
          <Stat value={pct(x.wins / x.games)} label={tr(`победи в последните ${x.games}`, `wins in the last ${x.games}`)} />
          <Stat value={num(x.kda.ratio, 2)} label={`KDA: ${num(x.kda.k, 1)} / ${num(x.kda.d, 1)} / ${num(x.kda.a, 1)}`} />
          <Stat value={num(x.score, 1)} label={tr('средна оценка от 10', 'average score out of 10')} />
          <Form list={list} />
        </section>
        <DeathsPanel list={list} />
        <div className="cols">
          <div className="stack">
            <Versus metrics={x.metrics} count={x.games} />
            <Panel title={tr('Как ти върви лейнът', 'How your lane goes')}><LaneRecord x={x} /></Panel>
          </div>
          <Habits list={list} all={role === 'all'} />
        </div>
        <Pool list={list} />
        <Bans list={list} />
        {!matches.exhausted && <button className="btn wide" disabled={matches.loading} onClick={() => void window.draftly.loadMoreMatches()}>{matches.loading ? tr('Зареждам…', 'Loading…') : tr('Анализирай още 20 мача', 'Analyse 20 more matches')}</button>}
      </>}
    </div>
  )
}

/** The rank, the next division and an honest estimate of the way. */
function Way({ all }: { all: MatchAnalysis[] }) {
  const { app } = useStore()
  const rank = app.profile!.solo
  const f = useMemo(() => forecast(rank, app.lpHistory, all), [rank, app.lpHistory, all])
  return (
    <Panel className="way">
      <div className="way-now"><RankRing rank={rank} size={148} /><div><span>Solo/Duo</span><strong className="disp">{rank ? rankName(rank) : tr('Без ранк', 'Unranked')}</strong>{rank && <p>{rank.lp} LP</p>}</div></div>
      {f && <div className="way-next">
        <p className="way-goal">{f.winsToNext === 1 ? tr('Една победа', 'One win') : tr(`${f.winsToNext} поредни победи`, `${f.winsToNext} wins in a row`)} {tr('до', 'to')} <b>{f.next}</b></p>
        <p>{f.gamesToTier
          ? tr(`До ${f.tier}: около ${games(f.gamesToTier)}, ако продължиш така.`, `To ${f.tier}: about ${games(f.gamesToTier)} at this pace.`)
          : tr(`За ${f.tier} ти трябват над ${pct(f.breakEven)} победи. В последните мачове си на около ${pct(f.winRate)}.`, `For ${f.tier} you need to win more than ${pct(f.breakEven)}. Lately you are at about ${pct(f.winRate)}.`)}</p>
        <small>{tr(`Приблизително: +${num(f.gain)} LP за победа, −${num(f.loss)} за загуба.`, `Estimate: +${num(f.gain)} LP for a win, −${num(f.loss)} for a loss.`)}</small>
      </div>}
    </Panel>
  )
}

const NORMAL = [400, 430, 480, 490]
/** The win rate of every mode. The client counts the whole season only for ranked, so the rest comes from the loaded games and says so. */
function Rates({ all }: { all: MatchAnalysis[] }) {
  const { solo, flex } = useStore().app.profile!
  const recent = (ids: number[]) => { const l = all.filter((m) => !m.remake && ids.includes(m.queueId)); return { wins: l.filter((m) => m.win).length, losses: l.filter((m) => !m.win).length } }
  const rows = [
    { name: 'Solo/Duo', season: true, rank: solo, ...(solo ?? { wins: 0, losses: 0 }) }, { name: 'Flex', season: true, rank: flex, ...(flex ?? { wins: 0, losses: 0 }) },
    { name: 'Normal', season: false, rank: null, ...recent(NORMAL) }, { name: 'ARAM', season: false, rank: null, ...recent([450]) }
  ].map((r) => ({ ...r, n: r.wins + r.losses })).filter((r) => r.n >= (r.season ? 1 : 5))
  if (!rows.length) return null
  return (
    <Panel title={tr('Общ winrate', 'Total win rate')}>
      <ul className="rates">{rows.map((r) => <li key={r.name}>
        <p><b>{r.name}</b>{r.rank && <small>{rankName(r.rank)}, {r.rank.lp} LP</small>}</p>
        <strong className="disp">{num((r.wins / r.n) * 100, 1)}%</strong>
        <span className="rate-bar" aria-hidden="true"><i className="pos" style={{ width: `${(r.wins / r.n) * 100}%` }} /><i className="neg" /></span>
        <p><span><b className="t-pos">{r.wins}</b> {tr('победи', 'wins')}, <b className="t-neg">{r.losses}</b> {tr('загуби', 'losses')}</span><small>{r.season ? tr('целия сезон', 'whole season') : tr(`последни ${games(r.n)}`, `last ${games(r.n)}`)}</small></p>
      </li>)}</ul>
    </Panel>
  )
}

/** Every number against the lane opponent, weakest first; the weakest three come with what to do. */
function Versus({ metrics, count }: { metrics: Metric[]; count: number }) {
  const weak = metrics.filter((m) => m.edge <= -0.06).slice(0, 3)
  return (
    <Panel title={tr('Ти срещу опонента на твоята роля', 'You against your role opponent')} aside={<span className="muted">{tr('средно от', 'average of')} {games(count)}</span>}>
      {!metrics.length ? <p className="muted pad">{tr(`Нужни са поне ${MIN_GAMES} мача, за да има смисъл сравнението.`, `At least ${MIN_GAMES} games are needed for a fair comparison.`)}</p> : <>
        <div className="versus-head"><span /><span>{tr('Ти', 'You')}</span><span>{tr('Опонент', 'Opponent')}</span><span><i>{tr('по-слаб', 'worse')}</i><i>{tr('по-добър', 'better')}</i></span></div>
        <ul className="versus">{metrics.map((m) => <li key={m.id} className={weak.includes(m) ? 'weak' : ''}>
          <div><span>{m.label}</span><b>{show(m, m.mine)}</b><span className="muted">{show(m, m.theirs)}</span><Edge value={m.edge * 2} /></div>
          {weak.includes(m) && <p>{m.advice}</p>}
        </li>)}</ul>
      </>}
    </Panel>
  )
}

function Habits({ list, all }: { list: MatchAnalysis[]; all: boolean }) {
  const found = useMemo(() => habits(list, { role: ROLE_NAME }), [list])
  const spread = useMemo(() => (all ? roleSpread(list) : null), [list, all])
  const row = (x: { games: number; wins: number }) => <>{pct(x.wins / x.games)} <small>{tr(`${x.wins} от ${x.games}`, `${x.wins} of ${x.games}`)}</small></>
  return (
    <Panel title={tr('Кога печелиш', 'When you win')}>
      {!found.length && !spread ? <p className="muted">{tr('Още няма ясна разлика. С повече мачове ще се покаже.', 'No clear difference yet. More games will show it.')}</p> : <ul className="habits">
        {spread && <li className="bad"><ArrowDown size={19} aria-hidden="true" /><div><h3>{tr(`${spread.roles.length} роли в ${games(spread.games)}`, `${spread.roles.length} roles in ${games(spread.games)}`)}</h3><p>{spread.roles.map((r) => `${ROLE_NAME[r.role]} ${r.wins}/${r.games}`).join(', ')}.</p><p>{tr('Избери една основна и една резервна. Така се качва най-бързо.', 'Choose one main and one backup. That is the fastest way up.')}</p></div></li>}
        {found.map((h) => <li key={h.id} className={h.good ? 'good' : 'bad'}>{h.good ? <ArrowUp size={19} aria-hidden="true" /> : <ArrowDown size={19} aria-hidden="true" />}<div><h3>{h.text}</h3><p className="habit-nums"><b>{row(h.with)}</b> <span>{tr('иначе', 'otherwise')} {row(h.without)}</span></p><p>{h.tip}</p></div></li>)}
      </ul>}
    </Panel>
  )
}

const VERDICT: Record<Verdict, [string, string]> = { climb: ['Качва те', 'Climb with it'], keep: ['Става', 'Fine'], drop: ['Остави го за normal', 'Keep it for normals'], few: ['Малко мачове', 'Few games'] }
function Pool({ list }: { list: MatchAnalysis[] }) {
  const { champion } = useStore()
  const pool = useMemo(() => championPool(list), [list])
  const [all, setAll] = useState(false)
  return (
    <Panel title={tr('С кого да качваш', 'Who to climb with')}>
      <table className="table">
        <thead><tr><th>{tr('Шампион', 'Champion')}</th><th>{tr('Съвет', 'Advice')}</th><th className="r">{tr('Победи', 'Wins')}</th><th className="r">KDA</th><th className="r">{tr('CS/мин', 'CS/min')}</th><th className="r">{tr('Оценка', 'Score')}</th><th className="r" title={tr('Спечелени минус изгубени лейнове', 'Lanes won minus lanes lost')}>{tr('Лейн', 'Lane')}</th><th className="r">{tr('Пази се от', 'Watch out for')}</th></tr></thead>
        <tbody>{pool.slice(0, all ? 40 : 6).map((c) => (
          <tr key={c.championId}>
            <td><span className="who"><ChampButton id={c.championId} role={c.role} size={36} /><span>{champion(c.championId)?.name}<small>{c.role && ROLE_NAME[c.role]}</small></span></span></td>
            <td><em className={`verdict ${c.verdict}`}>{tr(...VERDICT[c.verdict])}</em></td>
            <td className="r"><b>{pct(c.wins / c.games)}</b><small>{tr(`${c.wins} от ${c.games}`, `${c.wins} of ${c.games}`)}</small></td><td className="r">{num(c.kda, 2)}</td><td className="r">{num(c.csPerMin, 1)}</td><td className="r">{num(c.score, 1)}</td>
            <td className={`r ${c.lane > 0 ? 't-pos' : c.lane < 0 ? 't-neg' : ''}`}>{signed(c.lane)}</td><td className="r"><CounterIcons id={c.championId} role={c.role} /></td>
          </tr>))}</tbody>
      </table>
      {pool.length > 6 && <button type="button" className="text-btn" onClick={() => setAll(!all)}>{all ? tr('Покажи по-малко', 'Show fewer') : tr(`Покажи всички ${pool.length}`, `Show all ${pool.length}`)}</button>}
    </Panel>
  )
}

function Bans({ list }: { list: MatchAnalysis[] }) {
  const { champion } = useStore()
  const found = useMemo(() => threats(list).slice(0, 6), [list])
  if (!found.length) return null
  return (
    <Panel title={tr('Кого да банваш', 'Who to ban')} aside={<span className="muted">{tr('герои, срещу които губиш', 'champions you lose to')}</span>}>
      <ul className="threats">{found.map((t) => <li key={t.championId}><ChampButton id={t.championId} role={t.role} size={48} /><span><b>{champion(t.championId)?.name}</b><small>{tr(`Загуби ${t.games - t.wins} от ${games(t.games)}`, `Lost ${t.games - t.wins} of ${games(t.games)}`)}</small></span><span className="threat-counters"><small>{tr('Контрират го', 'Countered by')}</small><CounterIcons id={t.championId} role={t.role} /></span></li>)}</ul>
    </Panel>
  )
}

function Form({ list }: { list: MatchAnalysis[] }) {
  const { champion } = useStore()
  const { openMatch } = useNav()
  return (
    <div className="form">
      <div>{list.slice(0, 20).reverse().map((m) => {
        const me = m.players.find((p) => p.pid === m.me)!
        const text = `${m.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss')} ${tr('с', 'with')} ${champion(me.championId)?.name}, ${me.kills}/${me.deaths}/${me.assists} (${kda(me)}), ${tr('оценка', 'score')} ${num(me.score, 1)}`
        return <button key={m.gameId} title={text} aria-label={text} className={m.win ? 'w' : 'l'} onClick={() => openMatch(m.gameId)}><i style={{ height: `${12 + me.score * 8.8}%` }} /></button>
      })}</div>
      <span>{tr('Последни мачове: височината е оценката,', 'Recent games: height is the score,')} <b className="t-pos">{tr('синьо', 'blue')}</b> {tr('е победа,', 'is a win,')} <b className="t-neg">{tr('червено', 'red')}</b> {tr('е загуба', 'is a loss')}</span>
    </div>
  )
}

function LaneRecord({ x }: { x: ReturnType<typeof buildInsights> }) {
  const l = x.lanes
  if (!l.total) return <p className="muted pad">{tr('Няма данни за лейн фазата в тези мачове.', 'No laning data in these matches.')}</p>
  const rows: [string, number, string][] = [
    [tr('Гапнал си', 'You gapped'), l.gapped, 'pos'], [tr('Спечелил си', 'You won'), l.won, 'pos soft'], [tr('Равен', 'Even'), l.even, 'mid'], [tr('Изгубил си', 'You lost'), l.lost, 'neg soft'], [tr('Гапнат си', 'Got gapped'), l.gotGapped, 'neg']
  ]
  const max = Math.max(...rows.map((r) => r[1]))
  return (
    <div className="lane-record">
      {rows.map(([label, n, cls]) => <div key={label}><span>{label}</span><i><b className={cls} style={{ width: `${(n / max) * 100}%` }} /></i><strong>{n}</strong></div>)}
      <p>
        {x.whenAhead.games > 0 && <>{tr('След спечелен лейн печелиш', 'After winning lane you win')} <b>{x.whenAhead.wins} {tr('от', 'of')} {games(x.whenAhead.games)}</b>. </>}
        {x.whenBehind.games > 0 && <>{tr('След изгубен', 'After losing it')}: <b>{x.whenBehind.wins} {tr('от', 'of')} {games(x.whenBehind.games)}</b>.</>}
      </p>
    </div>
  )
}

function LpChart({ points }: { points: LpPoint[] }) {
  const id = useId()
  const [hover, setHover] = useState<number | null>(null)
  const list = points.slice(-60)
  if (list.length < 2) return <p className="muted">{tr('Клиентът не пази стари стойности, затова графиката започва от днес. Първата промяна ще се появи след следващия ти Solo/Duo мач.', 'The client keeps no old values, so the chart starts today. The first change shows up after your next Solo/Duo game.')}</p>
  const values = list.map(absoluteLp)
  const W = 640, H = 210, L = 92, R = 14, T = 12, B = 14
  const pad = Math.max(20, (Math.max(...values) - Math.min(...values)) * 0.15)
  const lo = Math.max(0, Math.min(...values) - pad), hi = Math.max(...values) + pad
  const x = (i: number) => L + (i / (list.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const lines = Array.from({ length: 40 }, (_, i) => i * 100).filter((v) => v > lo && v < hi)
  const step = Math.ceil(lines.length / 4)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const at = hover ?? list.length - 1
  return (
    <div className="lp">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr(`LP от ${lpName(values[0])} до ${lpName(values.at(-1)!)}`, `LP from ${lpName(values[0])} to ${lpName(values.at(-1)!)}`)} onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const i = Math.round((((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (list.length - 1))
          setHover(Math.max(0, Math.min(list.length - 1, i)))
        }}>
        {lines.filter((_, i) => i % step === 0).map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{lpName(v)}</text></g>)}
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop className="lp-top" /><stop offset="1" className="lp-low" /></linearGradient></defs>
        <path d={`${line}L${x(list.length - 1)},${H - B}L${L},${H - B}Z`} fill={`url(#${id})`} />
        <path d={line} className="lp-line" />
        <circle cx={x(at)} cy={y(values[at])} r="5" className="lp-dot" />
      </svg>
      <p>{new Date(list[at].at).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}: <b>{lpName(values[at])}, {list[at].lp} LP</b>{at > 0 && ` (${signed(values[at] - values[at - 1])})`}</p>
    </div>
  )
}
