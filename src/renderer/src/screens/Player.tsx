import { tr } from '../../../shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, Pin } from 'lucide-react'
import { factsOf, summarize } from '../../../shared/player'
import { SMURF_LABEL, smurfReport } from '../../../shared/smurf'
import type { MatchAnalysis, PlayerGame, PlayerProfile, PlayerRank, WinLoss } from '../../../shared/types'
import { ago, clock, games, kda, num, pct, queueName, rankName, ROLE_NAME, useStore } from '../data'
import { ChampButton } from '../ui/Counters'
import { Art, useAmbient } from '../ui/ambient'
import { RankRing } from '../ui/Rank'
import { rate, useSeason, winsLosses } from '../ui/Season'
import { Champ, Empty, Item, Panel, Rune, Segmented, Spell, Stat } from '../ui/parts'
import { MatchBoard } from './Matches'

type Filter = 'all' | 'solo' | 'flex' | 'aram'
const FILTER: Record<Filter, (g: PlayerGame) => boolean> = { all: () => true, solo: (g) => g.queueId === 420, flex: (g) => g.queueId === 440, aram: (g) => g.mapId === 12 }
const STEP = 20

export function PlayerScreen({ puuid, back }: { puuid: string; back: () => void }) {
  const { champion, stat, matches, app } = useStore()
  const [p, setP] = useState<PlayerProfile | null>(null)
  const [list, setList] = useState<PlayerGame[] | null>(null)
  const [failed, setFailed] = useState<'profile' | 'games' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [shown, setShown] = useState(STEP)
  useEffect(() => {
    let on = true
    setFailed(null)
    window.draftly.player(puuid).then((x) => { if (on) setP(x) }, () => { if (on) setFailed('profile') })
    window.draftly.playerGames(puuid).then((x) => { if (on) setList(x) }, () => { if (on) setFailed((f) => f ?? 'games') })
    return () => { on = false }
  }, [puuid, attempt])

  const picked = useMemo(() => (list ?? []).filter(FILTER[filter]), [list, filter])
  const s = useMemo(() => summarize(picked), [picked])
  const solo = useMemo(() => summarize((list ?? []).filter(FILTER.solo)), [list])
  const flex = useMemo(() => summarize((list ?? []).filter(FILTER.flex)), [list])
  const smurf = useMemo(() => (p && list?.length ? smurfReport(factsOf(p, list)) : null), [p, list])
  /** games of the user in which this player took part */
  const shared = useMemo(() => matches.items.flatMap((m) => {
    const them = m.players.find((x) => x.puuid === puuid)
    return them && !m.remake ? [{ ally: them.team === m.players.find((x) => x.pid === m.me)!.team, won: m.win }] : []
  }), [matches.items, puuid])

  const season = useSeason(puuid)
  const heroId = p ? p.masteries[0]?.championId ?? list?.[0]?.championId ?? 0 : 0
  useAmbient(heroId)
  const pinned = !!app.book.players.find((x) => x.puuid === puuid)?.pinned

  const goBack = <button type="button" className="btn small back" onClick={back}><ArrowLeft size={17} aria-hidden="true" />{tr('Назад', 'Back')}</button>
  const retry = <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>{tr('Опитай пак', 'Try again')}</button>
  if (!p) return <div className="page">{goBack}{failed === 'profile' ? <><Empty title={tr('Профилът не се зареди', 'The profile did not load')}>{tr('Провери дали League клиентът е отворен.', 'Check that the League client is open.')}</Empty><p className="center">{retry}</p></> : <Empty title={tr('Зареждам профила…', 'Loading the profile…')} />}</div>

  const record = (ally: boolean) => { const g = shared.filter((x) => x.ally === ally); return { n: g.length, w: g.filter((x) => x.won).length } }
  const withMe = record(true), against = record(false)
  return (
    <div className="page">
      <header className="hero their-hero">
        <Art id={heroId} />
        <img className="avatar" src={`https://ddragon.leagueoflegends.com/cdn/${stat.version}/img/profileicon/${p.iconId}.png`} alt="" />
        <div className="hero-name">
          <div className="hero-tools">{goBack}{p.gameName && <button type="button" className="btn small" aria-pressed={pinned} onClick={() => void window.draftly.pinPlayer(puuid, !pinned)}><Pin size={16} aria-hidden="true" />{pinned ? tr('Закачен', 'Pinned') : tr('Закачи', 'Pin')}</button>}</div>
          <h1>{p.gameName || tr('Неизвестен', 'Unknown')}{p.tagLine && <span>#{p.tagLine}</span>}</h1>
          <p>{tr('Ниво', 'Level')} {p.level}{solo.roles[0] && ` · ${tr('най-често', 'mostly')} ${ROLE_NAME[solo.roles[0].role]}`}{smurf && <> · <span title={smurf.reasons.join('\n')}>{tr(...SMURF_LABEL[smurf.verdict])}, {smurf.percent}%</span></>}</p>
          {shared.length > 0 && <p>{withMe.n > 0 && <>{tr('В твоя отбор', 'On your team')}: <b>{tr(`спечелихте ${withMe.w} от ${games(withMe.n)}`, `you won ${withMe.w} of ${games(withMe.n)}`)}</b>. </>}{against.n > 0 && <>{tr('Срещу теб', 'Against you')}: <b>{tr(`победил си в ${against.w} от ${games(against.n)}`, `you won ${against.w} of ${games(against.n)}`)}</b>.</>}</p>}
        </div>
        <TheirRank title="Solo/Duo" rank={p.solo} recent={solo} season={season?.solo} main />
        <TheirRank title="Flex" rank={p.flex} recent={flex} season={season?.flex} />
      </header>

      {p.hidden ? <Empty title={tr('Този играч е скрил историята си', 'This player hides their match history')} />
        : failed === 'games' ? <><Empty title={tr('Мачовете не се заредиха', 'The matches did not load')} /><p className="center">{retry}</p></>
          : !list ? <Empty title={tr('Зареждам мачовете…', 'Loading matches…')}>{tr('Клиентът дава историята бавно, обикновено до 10 секунди.', 'The client returns the history slowly, usually within 10 seconds.')}</Empty>
            : <>
              <div className="filters">
                <Segmented label={tr('Опашка', 'Queue')} value={filter} onChange={(f) => { setFilter(f); setShown(STEP) }} options={[{ value: 'all', label: tr('Всички', 'All') }, { value: 'solo', label: 'Solo/Duo' }, { value: 'flex', label: 'Flex' }, { value: 'aram', label: 'ARAM' }]} />
                <span className="muted">{tr(`от последните ${games(list.length)}`, `from the last ${games(list.length)}`)}</span>
              </div>
              {!s.games ? <Empty title={tr('Няма мачове с този филтър', 'No matches with this filter')} /> : <>
                <div className="summary">
                  <Stat value={pct(s.wins / s.games)} label={tr(`winrate, ${s.wins} от ${s.games}`, `win rate, ${s.wins} of ${s.games}`)} />
                  <Stat value={num(s.kda.ratio, 2)} label={`KDA: ${num(s.kda.k, 1)} / ${num(s.kda.d, 1)} / ${num(s.kda.a, 1)}`} />
                  <Stat value={num(s.csPerMin, 1)} label={tr('CS/мин', 'CS/min')} />
                  <Stat value={String(Math.abs(s.streak))} label={s.streak > 0 ? (s.streak === 1 ? tr('поредна победа', 'win in a row') : tr('поредни победи', 'wins in a row')) : s.streak === -1 ? tr('поредна загуба', 'loss in a row') : tr('поредни загуби', 'losses in a row')} />
                </div>
                <div className="cols">
                  <Panel title={tr('Шампиони', 'Champions')}>
                    <table className="table">
                      <thead><tr><th>{tr('Шампион', 'Champion')}</th><th className="r">{tr('Мачове', 'Games')}</th><th className="r">Winrate</th><th className="r">KDA</th><th className="r">{tr('CS/мин', 'CS/min')}</th></tr></thead>
                      <tbody>{s.champions.slice(0, 7).map((c) => <tr key={c.championId}><td><span className="who"><ChampButton id={c.championId} size={32} />{champion(c.championId)?.name}</span></td><td className="r">{c.games}</td><td className="r"><b>{pct(c.wins / c.games)}</b></td><td className="r">{num(c.kda, 2)}</td><td className="r">{num(c.csPerMin, 1)}</td></tr>)}</tbody>
                    </table>
                  </Panel>
                  <div className="stack">
                    {s.roles.length > 0 && <Panel title={tr('Роли', 'Roles')}><div className="lane-record">{s.roles.map((r) => <div key={r.role}><span>{ROLE_NAME[r.role]}</span><i><b className="mid" style={{ width: `${(r.games / s.roles[0].games) * 100}%` }} /></i><strong>{r.games}</strong></div>)}</div></Panel>}
                    {p.masteries.length > 0 && <Panel title={tr('Най-много mastery', 'Top mastery')}><ul className="masteries">{p.masteries.map((m) => <li key={m.championId}><ChampButton id={m.championId} size={36} /><span><b>{champion(m.championId)?.name}</b><small>{num(m.points)} · {tr('ниво', 'level')} {m.level}</small></span></li>)}</ul></Panel>}
                  </div>
                </div>
                <Panel title={tr('Мачове', 'Matches')}>
                  <ul className="history">{picked.slice(0, shown).map((g) => <GameRow key={g.gameId} g={g} puuid={puuid} name={p.gameName} />)}</ul>
                  {picked.length > shown && <button type="button" className="btn wide" onClick={() => setShown((n) => n + STEP)}>{tr('Покажи още', 'Show more')}</button>}
                </Panel>
              </>}
            </>}
    </div>
  )
}

function TheirRank({ title, rank, recent, season, main }: { title: string; rank: PlayerRank | null; recent: { games: number; wins: number }; season: WinLoss | null | undefined; main?: boolean }) {
  const short = (r: { tier: string; division: string }) => rankName({ ...r, queue: '', lp: 0, wins: 0, losses: 0 })
  return (
    <div className={'rank' + (main ? ' main' : '')}>
      {main && <RankRing rank={rank} size={92} />}
      <div><span>{title}</span>
      {rank ? <>
        <strong className="disp">{rankName(rank)}</strong>
        <p>{rank.lp} LP{!season && <> · {tr(`${num(rank.wins)} победи този сезон`, `${num(rank.wins)} wins this season`)}</>}</p>
        {season && <p className="season"><b className="disp">{rate(season)}</b> {tr('за сезона', 'this season')}<br />{winsLosses(season)}</p>}
        {main && (rank.peak || rank.lastSeason) && <p>{rank.peak && `${tr('връх', 'peak')} ${short(rank.peak)}`}{rank.peak && rank.lastSeason && ' · '}{rank.lastSeason && `${tr('миналия сезон', 'last season')} ${short(rank.lastSeason)}`}</p>}
      </> : <strong className="disp none">{tr('Без ранк', 'Unranked')}</strong>}
      {recent.games > 0 && <p><b>{pct(recent.wins / recent.games)}</b> winrate {tr('в последните', 'in the last')} {games(recent.games)}</p>}
      </div>
    </div>
  )
}


function GameRow({ g, puuid, name }: { g: PlayerGame; puuid: string; name: string }) {
  const { champion } = useStore()
  const [open, setOpen] = useState(false)
  const [m, setM] = useState<MatchAnalysis | 'error' | null>(null)
  const toggle = () => {
    setOpen(!open)
    if (!open && (!m || m === 'error')) { setM(null); window.draftly.playerMatch(g.gameId, puuid).then(setM, () => setM('error')) }
  }
  return (
    <li>
      <button type="button" className={`history-row ${g.remake ? '' : g.win ? 'w' : 'l'}`} aria-expanded={open} onClick={toggle}>
        <Champ id={g.championId} size={44} />
        <span className="mini"><Spell id={g.spells[0]} size={20} /><Spell id={g.spells[1]} size={20} /></span>
        <span className="mini"><Rune id={g.keystone} size={20} /><Rune id={g.subStyle} size={17} /></span>
        <span className="history-what"><b>{g.remake ? tr('Римейк', 'Remake') : g.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss')}</b><small>{champion(g.championId)?.name}{g.role && ` · ${ROLE_NAME[g.role]}`}</small></span>
        <span><b>{g.kills}/{g.deaths}/{g.assists}</b><small>{kda(g)}</small></span>
        <span><b>{g.cs} CS</b><small>{num(g.cs / Math.max(1, g.duration / 60), 1)}{tr('/мин', '/min')}</small></span>
        <span className="items">{g.items.map((id, i) => <Item key={i} id={id} size={26} />)}</span>
        <span className="r"><b>{queueName(g.queueId)}</b><small>{clock(g.duration)} · {ago(g.createdAt)}</small></span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && <div className="history-open">{m === 'error' ? <p className="muted">{tr('Мачът не се зареди. Затвори го и опитай пак.', 'The match did not load. Close it and try again.')}</p> : m ? <MatchBoard m={m} name={name} /> : <p className="muted">{tr('Зареждам мача…', 'Loading the match…')}</p>}</div>}
    </li>
  )
}
