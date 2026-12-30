import { tr } from '../../../shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Check, Crosshair } from 'lucide-react'
import type { BanSuggestion, Build, BuildSet, DraftSlot, DraftState, ExploreResult, Role, Suggestion } from '../../../shared/types'
import { itemKey } from '../../../shared/build'
import { spellPair } from '../../../shared/spells'
import { ROLES } from '../../../shared/types'
import { clock, games, num, pct, ROLE_NAME, useNow, useStore } from '../data'
import { CounterList, useCounters } from '../ui/Counters'
import { TeamPanel } from '../ui/Teams'
import { PlanPanel } from '../ui/Plan'
import { useAmbient } from '../ui/ambient'
import { Champ, ChampionPicker, Empty, Item, Panel, RuneTree, Segmented, Spell } from '../ui/parts'

/** Champion select, live. */
export function DraftLive({ d }: { d: DraftState }) {
  const { champion } = useStore()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const choose = (id: number, kind: 'pick' | 'ban', lock = false) => {
    setError(null); setBusy(true)
    void window.draftly.chooseChampion(id, kind, lock).then(setError).finally(() => setBusy(false))
  }
  const opp = d.opponentId ? champion(d.opponentId)?.name : null
  const showPicks = !d.locked && !d.aram
  useAmbient(d.myChampionId || d.allies.find((a) => a.championId)?.championId)
  return (
    <div className="page">
      <div className="draft-board">
        <Side slots={d.allies} title={tr('Твоят отбор', 'Your team')} />
        <span className="vs disp">{d.role ? ROLE_NAME[d.role] : d.aram ? 'ARAM' : 'VS'}<Turn d={d} /></span>
        <Side slots={d.enemies} title={tr('Враговете', 'Enemies')} opponent={d.opponentId} pick={d.aram ? undefined : (id) => void window.draftly.setOpponent(id)} />
      </div>
      {!d.aram && <p className="hint">
        {opp ? <>{tr('Опонент на лейна', 'Lane opponent')}: <b>{opp}</b>{d.opponentManual ? '.' : tr(' (предполагаем). Ако не е той, натисни правилния шампион горе.', ' (our guess). If it is someone else, click the right champion above.')}</> : tr('Опонентът ти още не е избран. Съветите ще се обновят, щом се появи.', 'Your opponent has not picked yet. The advice updates as soon as they do.')}
      </p>}
      {d.error && <p className="error" role="alert">{d.error}</p>}
      <Choice d={d} busy={busy} error={error} choose={choose} />
      {d.aram && d.bench.length > 0 && <Panel title={tr('Пейка: цъкни герой, за да го вземеш', 'Bench: click a champion to take it')}><div className="bench">{d.bench.map((id) => <button key={id} type="button" className="champ-btn" disabled={busy} title={champion(id)?.name} aria-label={tr(`Вземи ${champion(id)?.name}`, `Take ${champion(id)?.name}`)} onClick={() => choose(id, 'pick')}><Champ id={id} size={52} /></button>)}</div>{error && <p className="error" role="alert">{error}</p>}</Panel>}
      <div className="cols draft-cols">
        {showPicks && <div className="stack">
          <Picks list={d.suggestions} opponent={opp ?? null} loading={d.loading} onPick={d.canPick ? (id) => choose(id, 'pick') : undefined} selected={d.myChampionId} />
          <Bans list={d.banSuggestions} me={champion(d.myChampionId)?.name} onBan={d.turn === 'ban' ? (id) => choose(id, 'ban') : undefined} />
        </div>}
        {!showPicks && !d.aram && <div className="stack"><PlanPanel teams={d.teams} champ={d.myChampionId} role={d.role} opponentId={d.opponentId} />{d.teams && <TeamPanel t={d.teams} myChampion={d.myChampionId} />}</div>}
        <BuildPanel build={d.build} loading={d.loading} auto />
      </div>
      {showPicks && d.teams && <TeamPanel t={d.teams} myChampion={d.myChampionId} after />}
    </div>
  )
}

/** The champion about to be picked or banned, with the one button that makes it final. */
function Choice({ d, busy, error, choose }: { d: DraftState; busy: boolean; error: string | null; choose: (id: number, kind: 'pick' | 'ban', lock?: boolean) => void }) {
  const { champion } = useStore()
  const ban = d.turn === 'ban'
  if (d.aram || (!ban && !d.canPick)) return null
  const kind = ban ? 'ban' : 'pick'
  const id = ban ? d.banChampionId : d.myChampionId
  const name = champion(id)?.name
  const ally = ban && d.allies.some((a) => !a.isMe && a.championId === id)
  const text = !name ? (ban ? tr('Избери кого да банваш', 'Choose a champion to ban') : tr('Цъкни герой, за да го избереш', 'Click a champion to select it')) : name
  const hint = !name ? tr('От списъците долу или с търсачката.', 'From the lists below or with the search.')
    : ban ? (ally ? tr('Внимание: съотборник е показал този герой.', 'Careful: a teammate is showing this champion.') : tr('Избран за бан, още не е потвърден.', 'Selected for a ban, not confirmed yet.'))
      : d.turn === 'pick' ? tr('Избран е. Заключи, когато си готов.', 'Selected. Lock in when you are ready.') : tr('Отборът го вижда. Ще можеш да заключиш на твоя ред.', 'Your team can see it. You can lock in on your turn.')
  return (
    <div className="choice">
      <Champ id={id} size={52} />
      <div className="choice-text" role="status"><b>{text}</b><small className={error || ally ? 't-neg' : ''}>{error ?? hint}</small></div>
      <ChampionPicker label={ban ? tr('Друг герой за бан', 'Another champion to ban') : tr('Друг герой', 'Another champion')} value={null} onChange={(c) => { if (c) choose(c, kind) }} />
      <button type="button" className="btn primary" disabled={!name || busy || !d.turn} onClick={() => choose(id, kind, true)}>{ban ? tr(`Банни ${name ?? ''}`, `Ban ${name ?? ''}`) : tr(`Заключи ${name ?? ''}`, `Lock in ${name ?? ''}`)}</button>
    </div>
  )
}

function Turn({ d }: { d: DraftState }) {
  const now = useNow(!!d.endsAt)
  return <small className={d.turn ? 'my-turn' : ''}>{turnText(d)}{d.endsAt ? ` ${clock(Math.max(0, d.endsAt - now) / 1000)}` : ''}</small>
}

export const turnText = (d: DraftState) =>
  d.turn === 'ban' ? tr('Твой ред: бан', 'Your turn: ban') : d.turn === 'pick' ? tr('Твой ред: избор', 'Your turn: pick') : d.locked ? tr('Заключен', 'Locked in') : d.phase === 'PLANNING' ? tr('Покажи избор', 'Show your pick') : tr('Изчакай', 'Wait')

function Side({ slots, title, opponent, pick }: { slots: DraftSlot[]; title: string; opponent?: number | null; pick?: (id: number) => void }) {
  const { champion } = useStore()
  return (
    <div className="draft-side" aria-label={title}>
      {slots.map((s) => {
        const cls = `slot${s.isMe ? ' me' : ''}${opponent && s.championId === opponent ? ' opp' : ''}${s.locked ? '' : ' hover'}`
        const label = s.role ? ROLE_NAME[s.role] : '\u00a0'
        const body = <><Champ id={s.championId} size={58} /><small>{s.isMe ? tr('Ти', 'You') : label}</small></>
        return pick && s.championId
          ? <button key={s.cellId} className={cls} onClick={() => pick(s.championId)} title={tr(`Играя срещу ${champion(s.championId)?.name}`, `I'm against ${champion(s.championId)?.name}`)}>{body}</button>
          : <div key={s.cellId} className={cls}>{body}</div>
      })}
    </div>
  )
}

/** The lab: any role, any matchup, any time. */
export function ChampionsScreen() {
  const { matches } = useStore()
  const usual = useMemo(() => {
    const n = new Map<Role, number>()
    for (const m of matches.items) { const r = m.players.find((p) => p.pid === m.me)?.role; if (r) n.set(r, (n.get(r) ?? 0) + 1) }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]
  }, [matches.items])
  const [chosen, setChosen] = useState<Role | null>(null)
  const role = chosen ?? usual ?? 'mid'
  const [championId, setChampion] = useState<number | null>(null)
  const [opponentId, setOpponent] = useState<number | null>(null)
  const [data, setData] = useState<ExploreResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const { champion } = useStore()
  useAmbient(championId ?? opponentId)
  useEffect(() => {
    let live = true
    setLoading(true); setError(false)
    window.draftly.explore({ role, championId, opponentId })
      .then((r) => { if (live) setData(r) }).catch(() => { if (live) { setData(null); setError(true) } })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [role, championId, opponentId])

  return (
    <div className="page">
      <header className="page-head"><h1>{tr('Герои', 'Champions')}</h1></header>
      <p className="lead">{tr('Провери всеки matchup: кой е силен в ролята, с какво се бие и с какви руни.', 'Check any matchup: who is strong in the role, what beats them and with which runes.')}</p>
      <div className="explore">
        <Segmented label={tr('Роля', 'Role')} value={role} onChange={setChosen} options={ROLES.map((r) => ({ value: r, label: ROLE_NAME[r] }))} />
        <ChampionPicker label={tr('Срещу', 'Against')} value={opponentId} onChange={setOpponent} />
        <ChampionPicker label={tr('Играя с', 'Playing')} value={championId} onChange={setChampion} />
      </div>
      {error && <p className="error" role="alert">{tr('Статистиките не се заредиха. Провери интернет връзката си.', 'The stats did not load. Check your internet connection.')}</p>}
      <div className="cols draft-cols">
        <Picks list={data?.suggestions ?? []} opponent={opponentId ? champion(opponentId)?.name ?? null : null} loading={loading} onPick={setChampion} selected={championId} />
        <BuildPanel build={championId ? data?.build ?? null : null} loading={loading && !!championId} />
      </div>
      {(championId || opponentId) && <CounterPanel id={(championId ?? opponentId)!} role={role} />}
    </div>
  )
}

function CounterPanel({ id, role }: { id: number; role: Role }) {
  const { champion } = useStore()
  const { info } = useCounters(id, role)
  const name = champion(id)?.name
  return (
    <div className="cols draft-cols">
      <Panel title={tr(`Контра пикове срещу ${name}`, `Counter picks against ${name}`)} className={info ? '' : 'busy'}>{info ? <CounterList rows={info.hard} beatsThem role={info.role} /> : <p className="muted">{tr('Зареждам…', 'Loading…')}</p>}</Panel>
      <Panel title={tr(`${name} е добър срещу`, `${name} is good against`)} className={info ? '' : 'busy'}>{info ? <CounterList rows={info.easy} role={info.role} /> : <p className="muted">{tr('Зареждам…', 'Loading…')}</p>}</Panel>
    </div>
  )
}

function Picks({ list, opponent, loading, onPick, selected }: { list: Suggestion[]; opponent: string | null; loading: boolean; onPick?: (id: number) => void; selected?: number | null }) {
  const { champion } = useStore()
  const [tab, setTab] = useState<'most' | 'mine' | 'all'>('mine')
  const mineList = list.filter((s) => s.isMine)
  const most = list.filter((s) => s.mine.games > 0 || s.mine.points >= 20_000).sort((a, b) => b.mine.games - a.mine.games || b.mine.points - a.mine.points)
  const lists = { most, mine: mineList, all: list }
  const now = lists[tab].length ? tab : 'all'
  const shown = lists[now].slice(0, 8)
  return (
    <Panel title={opponent ? tr(`Най-добри срещу ${opponent}`, `Best against ${opponent}`) : tr('Най-добри за ролята', 'Best for the role')} className={loading ? 'busy' : ''}
      aside={<Segmented label={tr('Кои шампиони', 'Which champions')} value={now} onChange={setTab} options={[{ value: 'most', label: tr('Най-играни', 'Most played') }, { value: 'mine', label: tr('Моите', 'Mine') }, { value: 'all', label: tr('Всички', 'All') }]} />}>
      {!shown.length ? <p className="muted pad">{loading ? tr('Зареждам статистики…', 'Loading stats…') : tr('Няма данни за тази роля.', 'No data for this role.')}</p> :
        <ol className="picks">{shown.map((s, i) => {
          const body = <>
            <Champ id={s.championId} size={44} />
            <span className="pick-text"><b>{champion(s.championId)?.name}{s.matchup && s.matchup.winRate >= 0.515 && s.matchup.games >= 100 && <em>{tr('контра пик', 'counter pick')}</em>}</b><small>
              {s.matchup ? tr(`${pct(s.matchup.winRate, 1)} победи срещу ${opponent}, ${games(s.matchup.games)}`, `${pct(s.matchup.winRate, 1)} wins against ${opponent}, ${games(s.matchup.games)}`) : tr(`${pct(s.metaWinRate ?? 0.5, 1)} победи в ролята`, `${pct(s.metaWinRate ?? 0.5, 1)} wins in the role`)}
              {s.mine.games > 0 && tr(` · ти: ${s.mine.wins} от ${s.mine.games}`, ` · you: ${s.mine.wins} of ${s.mine.games}`)}
            </small></span>
            <strong className="disp" title={tr('Matchup, твоите резултати и опит, събрани в едно число', 'Matchup, your results and experience in one number')}>{num(s.score, 1)}</strong>
          </>
          const cls = `pick${i === 0 ? ' best' : ''}`
          return <li key={s.championId}>{onPick ? <button className={cls} aria-pressed={selected === s.championId} onClick={() => onPick(s.championId)}>{body}</button> : <div className={cls}>{body}</div>}</li>
        })}</ol>}
    </Panel>
  )
}

function Bans({ list, me, onBan }: { list: BanSuggestion[]; me?: string; onBan?: (id: number) => void }) {
  const { champion } = useStore()
  if (!list.length || !me) return null
  return (
    <Panel title={tr(`Банни, ако играеш ${me}`, `Ban if you play ${me}`)}>
      <ul className="bans">{list.map((b) => {
        const body = <><Champ id={b.championId} size={40} /><span><b>{champion(b.championId)?.name}</b><small>{tr('бие те в', 'beats you in')} {pct(b.lossRate, 1)}</small></span></>
        return <li key={b.championId}>{onBan ? <button type="button" onClick={() => onBan(b.championId)}>{body}</button> : body}</li>
      })}</ul>
    </Panel>
  )
}

function BuildPanel({ build, loading, auto }: { build: Build | null; loading: boolean; auto?: boolean }) {
  const { app, champion } = useStore()
  const [index, setIndex] = useState(0)
  const id = build ? `${build.championId}-${build.opponentId}-${build.role}` : ''
  useEffect(() => setIndex(0), [id])
  if (!build) return <Panel title={tr('Руни и предмети', 'Runes and items')}><p className="muted pad">{loading ? tr('Зареждам…', 'Loading…') : tr('Избери шампион, за да видиш руните и предметите за него.', 'Pick a champion to see its runes and items.')}</p></Panel>
  const page = build.runes[Math.min(index, build.runes.length - 1)]
  const me = champion(build.championId)?.name
  const opp = build.opponentId ? champion(build.opponentId)?.name : null
  const status = app.runeStatus
  const applied = !!page && status.state === 'applied' && status.perks.join() === page.perks.join()
  const source = build.source === 'matchup' ? tr(`Руни точно срещу ${opp}`, `Runes exactly against ${opp}`) : build.source === 'general' ? (opp ? tr(`Малко мачове срещу ${opp}, това са общите руни`, `Few games against ${opp}, these are the general runes`) : tr('Най-играните руни', 'Most played runes')) : tr('Руни, препоръчани от Riot', 'Runes recommended by Riot')
  return (
    <Panel title={opp ? tr(`${me} срещу ${opp}`, `${me} against ${opp}`) : me} className={loading ? 'busy' : ''}
      aside={build.matchup && <span className={build.matchup.winRate >= 0.5 ? 't-pos' : 't-neg'}><b>{pct(build.matchup.winRate, 1)}</b> {tr('победи', 'wins')}, {games(build.matchup.games)}</span>}>
      <p className="source">{source}{page && page.games > 0 && <>: <b>{pct(page.winRate, 1)}</b> {tr('победи в', 'wins in')} {games(page.games)}</>}</p>
      {page ? <>
        {build.runes.length > 1 && <Segmented label={tr('Вариант руни', 'Rune option')} value={String(index)} onChange={(v) => setIndex(Number(v))}
          options={build.runes.map((r, i) => ({ value: String(i), label: i === 0 ? tr('Най-добри', 'Best') : tr(`Вариант ${i + 1}`, `Option ${i + 1}`) }))} />}
        <RuneTree page={page} />
        <div className="apply">
          <button className="btn primary" disabled={!app.connected || status.state === 'applying' || applied} onClick={() => void window.draftly.applyRunes(build, index)}>
            {applied ? <><Check size={18} aria-hidden="true" />{tr('Сложени в клиента', 'Set in the client')}</> : status.state === 'applying' ? tr('Слагам…', 'Setting…') : tr('Сложи руните', 'Set the runes')}
          </button>
          <span className={status.state === 'error' ? 't-neg' : 'muted'} role="status">
            {status.state === 'error' ? status.message : !app.connected ? tr('Отвори League клиента.', 'Open the League client.') : auto && app.settings.autoRunes && !applied ? tr('Ще се сложат сами, щом заключиш.', 'They will be set once you lock in.') : ''}
          </span>
        </div>
      </> : <Empty title={tr('Няма руни за този шампион', 'No runes for this champion')} />}
      <dl className="build">
        <Set label={tr('Спелове (D, F)', 'Spells (D, F)')} set={build.spells && { ...build.spells, ids: spellPair(build, app.settings.flashSlot) ?? build.spells.ids }} spells />
        {build.skillOrder.length > 0 && <div><dt>{tr('Умения', 'Skills')}</dt><dd className="skills">{build.skillOrder.join(' › ')}</dd></div>}
        <Set label={tr('Начало', 'Start')} set={build.starter} />
        <Set label={tr('Основни предмети', 'Core items')} set={build.core} />
        <Items label={tr('Обувки', 'Boots')} ids={build.bootOptions} />
        <Items label={build.laterVersus && opp ? tr(`Следващи срещу ${opp}`, `Next against ${opp}`) : tr('Следващи предмети', 'Next items')} ids={build.later} />
      </dl>
      {auto && <SpellsButton build={build} />}
      {build.core && <ItemsButton build={build} auto={auto} />}
      {build.tip && <p className="tip"><Crosshair size={17} aria-hidden="true" /><span lang="en">{build.tip}</span></p>}
    </Panel>
  )
}

const Items = ({ label, ids }: { label: string; ids: number[] }) =>
  ids.length ? <div><dt>{label}</dt><dd>{ids.map((id) => <Item key={id} id={id} size={34} />)}</dd></div> : null

function SpellsButton({ build }: { build: Build }) {
  const { app } = useStore()
  const pair = spellPair(build, app.settings.flashSlot)
  if (!pair) return null
  const mine = app.spellStatus.pair?.join() === pair.join() ? app.spellStatus : null
  const applied = mine?.state === 'applied'
  return (
    <div className="apply items-apply">
      <button className="btn" disabled={!app.connected || mine?.state === 'applying' || applied} onClick={() => void window.draftly.applySpells(build)}>
        {applied ? <><Check size={18} aria-hidden="true" />{tr('Спеловете са сложени', 'Spells are set')}</> : mine?.state === 'applying' ? tr('Слагам…', 'Setting…') : tr('Сложи спеловете', 'Set the spells')}
      </button>
      <span className={mine?.state === 'error' ? 't-neg' : 'muted'} role="status">
        {mine?.state === 'error' ? mine.message : !applied && app.settings.autoSpells && !app.draft?.locked ? tr('Ще се сложат сами, щом заключиш.', 'They will be set once you lock in.') : ''}
      </span>
    </div>
  )
}

function ItemsButton({ build, auto }: { build: Build; auto?: boolean }) {
  const { app } = useStore()
  const mine = app.itemStatus.key === itemKey(build) ? app.itemStatus : null
  const applied = mine?.state === 'applied'
  return (
    <div className="apply items-apply">
      <button className="btn" disabled={!app.connected || mine?.state === 'applying' || applied} onClick={() => void window.draftly.applyItems(build)}>
        {applied ? <><Check size={18} aria-hidden="true" />{tr('В магазина на играта', 'In the in-game shop')}</> : mine?.state === 'applying' ? tr('Слагам…', 'Setting…') : tr('Сложи предметите в играта', 'Put the items in the game')}
      </button>
      <span className={mine?.state === 'error' ? 't-neg' : 'muted'} role="status">
        {mine?.state === 'error' ? mine.message : applied ? tr('Ще ги намериш в магазина като сет „Draftly“.', 'Look for the “Draftly” set in the shop.') : auto && app.settings.autoItems ? tr('Ще се сложат сами, щом заключиш.', 'They will be set once you lock in.') : ''}
      </span>
    </div>
  )
}

const Set = ({ label, set, spells }: { label: string; set: BuildSet | null; spells?: boolean }) =>
  set && <div><dt>{label}</dt><dd>{set.ids.map((id, i) => (spells ? <Spell key={i} id={id} size={34} /> : <Item key={i} id={id} size={34} />))}</dd></div>
