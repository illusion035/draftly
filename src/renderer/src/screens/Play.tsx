import { tr, type Pair } from '../../../shared/i18n'
import { Check } from 'lucide-react'
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { championPool, threats } from '../../../shared/climb'
import { matchTips } from '../../../shared/analysis'
import { nextItem, owns } from '../../../shared/build'
import { hypeLine, liveLine } from '../../../shared/coach'
import { buildInsights } from '../../../shared/insights'
import { lastSession, lpChange } from '../../../shared/session'
import { ROLES, type Build, type LiveEvent, type LiveGame, type LivePlayer, type Position, type ReadyCheck, type Role } from '../../../shared/types'
import { kda, ago, clock, num, pct, queueName, ROLE_NAME, signed, useNow, useStore } from '../data'
import { liveChance } from '../../../shared/team'
import { ChampButton, CounterIcons, OpenCard } from '../ui/Counters'
import { Art, useAmbient } from '../ui/ambient'
import { useNav } from '../ui/nav'
import { Hits, PlanPanel, useGoal } from '../ui/Plan'
import { ChanceBar, TeamPanel } from '../ui/Teams'
import { SmurfPanel, useSmurfs, type Suspect } from '../ui/Smurf'
import { PlayerName } from '../ui/Players'
import { SeasonLine } from '../ui/Season'
import { Champ, Item, Panel, Segmented, Stat } from '../ui/parts'
import { DraftLive } from './Draft'

const PHASE: Record<string, Pair> = {
  None: ['Готов за игра', 'Ready to play'], Lobby: ['В лоби', 'In a lobby'], Matchmaking: ['Търси мач', 'In queue'], ReadyCheck: ['Намерен е мач', 'Match found'],
  ChampSelect: ['Champion select', 'Champion select'], GameStart: ['Играта зарежда', 'Game loading'], InProgress: ['В игра', 'In game'], Reconnect: ['Прекъсната игра', 'Disconnected'],
  WaitingForStats: ['Играта свърши', 'Game over'], PreEndOfGame: ['Играта свърши', 'Game over'], EndOfGame: ['Играта свърши', 'Game over'],
  FailedToLaunch: ['Играта не тръгна', 'Game did not start'], TerminatedInError: ['Играта прекъсна с грешка', 'Game crashed']
}
export const phaseName = (phase: string) => (PHASE[phase] ? tr(...PHASE[phase]) : tr('Клиентът е свързан', 'Client connected'))

export function readyText(rc: ReadyCheck, now: number): string {
  if (rc.state === 'accepted') return tr('Мачът е приет.', 'Match accepted.')
  if (rc.state === 'skipped') return tr('Този мач няма да се приеме автоматично.', 'This match will not be accepted automatically.')
  if (rc.state === 'manual') return tr('Намерен е мач.', 'Match found.')
  return rc.acceptAt ? tr(`Намерен е мач. Приемам след ${Math.max(0, Math.ceil((rc.acceptAt - now) / 1000))} сек.`, `Match found. Accepting in ${Math.max(0, Math.ceil((rc.acceptAt - now) / 1000))} s.`) : tr('Приемам…', 'Accepting…')
}

const MODES = [{ id: 420, label: 'Solo/Duo' }, { id: 400, label: 'Normal Draft' }, { id: 440, label: 'Flex' }, { id: 450, label: 'ARAM' }]
const POSITIONS: { value: Position; label: string }[] = [...ROLES.map((r) => ({ value: r as Position, label: ROLE_NAME[r] })), { value: 'fill', label: 'Fill' }]

/** Follows the player by itself: queue, draft, game, review. */
export function PlayScreen() {
  const { app } = useStore()
  if (app.phase === 'ChampSelect' && app.draft) return <DraftLive d={app.draft} />
  const waiting = app.phase === 'Matchmaking' || app.phase === 'ReadyCheck'
  return <div className="page"><Now />{waiting && <Prepare role={app.play.queueId !== 450 && app.play.positions?.[0] !== 'fill' ? (app.play.positions?.[0] as Role | undefined) ?? null : null} />}</div>
}

function Now() {
  const { app } = useStore()
  const loading = <Hero title={tr('Играта зарежда', 'Game loading')}>{tr('Резултатът ще се появи тук, щом влезеш.', 'The score shows up here once you are in.')}</Hero>
  if (!app.connected) return <Hero title={tr('Отвори League клиента', 'Open the League client')}>{tr('Draftly ще се свърже сама, щом влезеш в акаунта си.', 'Draftly connects by itself once you log in.')}</Hero>
  switch (app.phase) {
    case 'Matchmaking': return <Searching />
    case 'ReadyCheck': return <Found />
    case 'ChampSelect': return <Hero title="Champion select">{tr('Зареждам драфта…', 'Loading the draft…')}</Hero>
    case 'GameStart': return loading
    case 'InProgress': return app.live ? <Live g={app.live} /> : loading
    case 'Reconnect': return <Reconnect />
    case 'WaitingForStats': case 'PreEndOfGame': return <Hero title={tr('Играта свърши', 'Game over')}>{tr('Чакам резултатите от клиента.', 'Waiting for the results from the client.')}</Hero>
    default: return <Start />
  }
}

/** The champion of the last game, or the most played one: whose art the screen wears. */
function useHeroId(): number {
  const { app, matches } = useStore()
  const last = matches.items.find((m) => m.gameId === app.finishedGameId) ?? matches.items[0]
  const id = last?.players.find((p) => p.pid === last.me)?.championId ?? app.profile?.masteries[0]?.championId ?? 0
  useEffect(() => { if (id) localStorage.setItem('hero', String(id)) }, [id])
  return id || Number(localStorage.getItem('hero')) || 103
}

function Hero({ title, children, action, big }: { title: ReactNode; children?: ReactNode; action?: ReactNode; big?: ReactNode }) {
  const heroId = useHeroId()
  useAmbient(heroId)
  return <section className="now">
    <Art id={heroId} />
    <div><h1>{title}</h1>{children && <p>{children}</p>}{action && <div className="now-actions">{action}</div>}</div>
    {big && <strong className="disp clock">{big}</strong>}
  </section>
}

/** Runs a client command and keeps its error next to the button that caused it. */
function useCommand(): { busy: boolean; error: string | null; run: (job: () => Promise<string | null>) => void } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (job: () => Promise<string | null>) => {
    setBusy(true); setError(null)
    void job().then(setError, () => setError(tr('Клиентът не отговори. Опитай пак.', 'The client did not respond. Try again.'))).finally(() => setBusy(false))
  }
  return { busy, error, run }
}

function Start() {
  const { app, matches, champion } = useStore()
  const { openMatch } = useNav()
  const { busy, error, run } = useCommand()
  const [queueId, setQueue] = useState(app.settings.queueId)
  const [chosen, setPositions] = useState<[Position, Position] | null>(null)
  const [first, second] = chosen ?? app.settings.positions ?? app.play.positions ?? ['fill', 'fill']
  const mode = MODES.find((m) => m.id === queueId) ?? MODES[0]
  const now = useNow(!!app.play.penaltyUntil)
  const penalty = app.play.penaltyUntil ? (app.play.penaltyUntil - now) / 1000 : 0
  const hype = useMemo(() => hypeLine(buildInsights(matches.items.filter((m) => m.mapId === 11)), app.profile?.solo ?? null, (id) => champion(id)?.name ?? '', Date.now() / 3.6e6), [matches.items, app.profile?.solo])
  const session = useMemo(() => lastSession(matches.items), [matches.items])
  const finished = matches.items.find((m) => m.gameId === app.finishedGameId)
  const blocked = app.play.members > 1 && !app.play.isLeader
  const stop = app.settings.stopAfter
  const tilted = !!session?.current && stop > 0 && session.lossStreak >= stop
  const heroId = useHeroId()

  const setFirst = (p: Position) => setPositions([p, p === 'fill' ? 'fill' : p === second ? (first === 'fill' ? 'fill' : first) : second])
  return (
    <>
      {finished && (
        <button className={`finished ${finished.win ? 'w' : 'l'}`} onClick={() => openMatch(finished.gameId)}>
          <Champ id={heroId} size={48} />
          <span><b>{finished.remake ? tr('Римейк', 'Remake') : finished.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss')}</b><small>{matchTips(finished)[0]?.title ?? tr('Мачът е анализиран', 'Match analysed')}</small></span>
          <em>{tr('Виж разбора', 'See the review')}</em>
        </button>
      )}
      <section className="now start">
        <Art id={heroId} />
        <div>
          <h1>{app.phase === 'Lobby' && app.play.members > 1 ? tr(`В лоби с още ${app.play.members - 1}`, `In a lobby with ${app.play.members - 1} more`) : tr('Готов за игра', 'Ready to play')}</h1>
          {tilted ? <p className="tilt" role="status"><b>{tr(`${session.lossStreak} поредни загуби.`, `${session.lossStreak} losses in a row.`)}</b> {tr('Почини 20 минути. LP-то няма да избяга, но концентрацията вече го направи.', 'Take 20 minutes off. The LP will wait, your focus already left.')}</p> : hype && <p className="hype">{hype}</p>}
          <Segmented label={tr('Режим', 'Mode')} value={String(mode.id)} onChange={(v) => setQueue(Number(v))} options={MODES.map((m) => ({ value: String(m.id), label: m.label }))} />
          {mode.id !== 450 && <div className="roles">
            <span>{tr('Основна роля', 'Main role')}</span>
            <Segmented label={tr('Основна роля', 'Main role')} value={first} onChange={setFirst} options={POSITIONS} />
            {first !== 'fill' && <>
              <span>{tr('Втора роля', 'Second role')}</span>
              <Segmented label={tr('Втора роля', 'Second role')} value={second === first ? 'fill' : second} onChange={(p) => setPositions([first, p])} options={POSITIONS.filter((p) => p.value !== first)} />
            </>}
          </div>}
        </div>
        <div className="go">
          <button className={`btn huge${tilted ? '' : ' primary'}`} disabled={busy || blocked || penalty > 0} onClick={() => run(() => window.draftly.startQueue(mode.id, [first, second === first ? 'fill' : second]))}>
            {busy ? tr('Пускам…', 'Starting…') : tr(`Търси ${mode.label}`, `Find ${mode.label}`)}
          </button>
          <p className={error ? 'error' : 'muted'} role="status">
            {error ?? (penalty > 0 ? tr(`Наказание: още ${clock(penalty)}`, `Penalty: ${clock(penalty)} left`) : blocked ? tr('Само лидерът на лобито може да търси.', 'Only the lobby leader can queue.') : app.play.members > 1 ? tr('Търсенето започва за цялото лоби.', 'The queue starts for the whole lobby.') : app.settings.autoAccept ? tr('Мачът ще се приеме автоматично.', 'The match will be accepted automatically.') : tr('Ще трябва да приемеш мача сам.', 'You will have to accept the match yourself.'))}
          </p>
        </div>
      </section>
      <Prepare role={mode.id === 450 || first === 'fill' ? null : first} />
    </>
  )
}

/** What to take into the next game: a goal, a champion and a ban. */
function Prepare({ role }: { role: Role | null }) {
  const { matches, champion } = useStore()
  const { go } = useNav()
  const openCard = useContext(OpenCard)
  const goal = useGoal()
  const pool = useMemo(() => championPool(matches.items), [matches.items])
  const bans = useMemo(() => threats(matches.items).slice(0, 3), [matches.items])
  const good = pool.filter((c) => c.verdict === 'climb' || c.verdict === 'keep')
  const forRole = good.filter((c) => !role || c.role === role)
  const picks = (forRole.length ? forRole : good).slice(0, 3)
  return (
    <div className="prepare">
      {goal && <Panel title={tr('Цел за следващия мач', 'Goal for the next game')} className="goal"><strong>{goal.title}</strong><p>{goal.how}</p><Hits hits={goal.hits} /></Panel>}
      {picks.length > 0 && <Panel title={role && forRole.length ? tr(`Избери за ${ROLE_NAME[role]}`, `Pick for ${ROLE_NAME[role]}`) : tr('Избери', 'Pick')} aside={<button type="button" className="text-btn" onClick={() => go('climb')}>{tr('Всички', 'All')}</button>}>
        <ul className="quick">{picks.map((c) => <li key={c.championId}><button type="button" onClick={() => openCard(c.championId, c.role)}><Champ id={c.championId} size={44} /><span><b>{champion(c.championId)?.name}</b><small>{tr(`${c.wins} победи от ${c.games}`, `${c.wins} wins of ${c.games}`)}</small></span></button></li>)}</ul>
      </Panel>}
      {bans.length > 0 && <Panel title={tr('Банни', 'Ban')}>
        <ul className="quick">{bans.map((b) => <li key={b.championId}><button type="button" onClick={() => openCard(b.championId, b.role)}><Champ id={b.championId} size={44} /><span><b>{champion(b.championId)?.name}</b><small>{tr(`би те в ${b.games - b.wins} от ${b.games}`, `beat you in ${b.games - b.wins} of ${b.games}`)}</small></span></button></li>)}</ul>
      </Panel>}
      <SessionPanel />
    </div>
  )
}

function Searching() {
  const { app } = useStore()
  const { busy, error, run } = useCommand()
  const s = app.play.search
  const now = useNow(!!s)
  const roles = app.play.positions?.filter((p, i) => i === 0 || p !== 'fill').map((p) => (p === 'fill' ? 'Fill' : ROLE_NAME[p])).join(' / ')
  return (
    <Hero title={tr('Търси мач', 'In queue')} big={s ? clock(Math.max(0, now - s.startedAt) / 1000) : '0:00'} action={<>
      <button className="btn" disabled={busy} onClick={() => run(() => window.draftly.stopQueue())}>{busy ? tr('Спирам…', 'Stopping…') : tr('Спри търсенето', 'Stop the queue')}</button>
      {!app.settings.autoAccept && <button className="btn" onClick={() => void window.draftly.setSettings({ autoAccept: true })}>{tr('Приемай вместо мен', 'Accept for me')}</button>}
      {error && <span className="error" role="alert">{error}</span>}
    </>}>
      {queueName(app.play.queueId)}{roles && ` · ${roles}`}{s && s.estimatedSec > 0 && tr(` · обикновено ${clock(s.estimatedSec)}`, ` · usually ${clock(s.estimatedSec)}`)}
      <br />{app.settings.autoAccept ? tr('Щом се намери мач, ще го приема вместо теб.', 'I will accept the match for you once it is found.') : tr('Автоматичното приемане е изключено.', 'Automatic accepting is off.')}
    </Hero>
  )
}

function Found() {
  const rc = useStore().app.readyCheck
  const now = useNow(rc?.state === 'pending')
  return <Hero title={rc ? readyText(rc, now) : tr('Намерен е мач.', 'Match found.')} action={rc && rc.state !== 'accepted' && <>
    <button className="btn huge primary accept" onClick={() => void window.draftly.acceptNow()}>{tr('Приеми сега', 'Accept now')}</button>
    {rc.state === 'pending' && <button className="btn" onClick={() => void window.draftly.skipAccept()}>{tr('Не приемай', 'Don\'t accept')}</button>}
  </>}>{rc?.state === 'accepted' && tr('Чакам останалите играчи.', 'Waiting for the other players.')}</Hero>
}

function Reconnect() {
  const { busy, error, run } = useCommand()
  return <Hero title={tr('Играта още върви', 'The game is still on')} action={<>
    <button className="btn primary" disabled={busy} onClick={() => run(() => window.draftly.reconnect())}>{tr('Върни се в играта', 'Return to the game')}</button>
    {error && <span className="error" role="alert">{error}</span>}
  </>}>{tr('Връзката ти е прекъсната.', 'You are disconnected.')}</Hero>
}

/* ---------- running game ---------- */
const EVENT: Record<LiveEvent['kind'], Pair> = { kill: ['', ''], tower: ['кула', 'a tower'], dragon: ['дракон', 'a dragon'], baron: ['Барон', 'Baron'], herald: ['Herald', 'Herald'], inhibitor: ['инхибитор', 'an inhibitor'] }

function Live({ g }: { g: LiveGame }) {
  const { app, matches, champion, stat } = useStore()
  const now = useNow(true)
  const seconds = Math.max(0, now - g.startedAt) / 1000
  const me = g.players.find((p) => p.isMe)!
  const rival = me.role ? g.players.find((p) => !p.ally && p.role === me.role) : undefined
  const kills = (ally: boolean) => g.players.filter((p) => p.ally === ally).reduce((t, p) => t + p.kills, 0)
  const count = (ally: boolean, kind: LiveEvent['kind']) => g.events.filter((e) => e.ally === ally && e.kind === kind).length
  const usual = useMemo(() => buildInsights(matches.items.filter((m) => m.mapId === 11 && m.players.find((p) => p.pid === m.me)?.role === me.role)), [matches.items, me.role])
  const usualCs = usual.metrics.find((m) => m.id === 'cs')?.mine
  const pace = seconds > 120 ? me.cs / (seconds / 60) : null
  const order = [...ROLES]
  const side = (ally: boolean) => g.players.filter((p) => p.ally === ally).sort((a, b) => (a.role ? order.indexOf(a.role) : 9) - (b.role ? order.indexOf(b.role) : 9))
  const people = g.players.filter((p) => !p.isMe)
  const ids = people.map((p) => p.puuid).join()
  const suspects = useMemo<Suspect[]>(() => people.map((p) => ({ puuid: p.puuid, championId: p.championId, ally: p.ally, role: p.role })), [ids])
  const reports = useSmurfs(suspects)
  const rivalSmurf = !!rival && (reports.get(rival.puuid)?.percent ?? 0) >= 60
  const feed = g.events.slice(-6).reverse()
  const chance = me.role ? liveChance(g, stat.prices, seconds, app.gameTeams?.chance) : null
  useAmbient(me.championId)

  return (
    <>
      <section className="now live">
        <Art id={me.championId} />
        <div><h1>{tr('В игра', 'In game')}</h1><p>{app.play.queueId ? queueName(app.play.queueId) : tr('На живо', 'Live')}{me.role && ` · ${ROLE_NAME[me.role]}`}</p><p className="hype">{liveLine(g, seconds, (id) => champion(id)?.name ?? '', rivalSmurf)}</p></div>
        <div className="live-score" aria-label={tr(`Резултат ${kills(true)} на ${kills(false)}`, `Score ${kills(true)} to ${kills(false)}`)}>
          <Objectives count={(k) => count(true, k)} /><strong className="disp t-pos">{kills(true)}</strong><span className="disp">{clock(seconds)}</span><strong className="disp t-neg">{kills(false)}</strong><Objectives count={(k) => count(false, k)} />
        </div>
        {chance && <ChanceNow {...chance} />}
      </section>
      <div className="cols live-cols">
        <div className="stack">
        <Panel title={tr('Резултат на живо', 'Live score')} aside={<span className="muted">{tr('winrate за сезона (мачове)', 'season win rate (games)')}</span>}>
          <div className="live-teams">{[true, false].map((ally) => <ul key={String(ally)} aria-label={ally ? tr('Твоят отбор', 'Your team') : tr('Вражеският отбор', 'Enemy team')}>{side(ally).map((p, i) => <LiveRow key={i} p={p} now={now} />)}</ul>)}</div>
        </Panel>
        {app.gameTeams && <TeamPanel t={app.gameTeams} myChampion={me.championId} />}
        <SmurfPanel list={suspects} reports={reports} myRole={me.role} live />
        </div>
        <div className="stack">
          <PlanPanel teams={app.gameTeams} champ={me.championId} role={me.role} opponentId={rival?.championId ?? null} game={{ g, seconds }} />
          {app.gameBuild?.core && <BuildNow b={app.gameBuild} owned={me.items} />}
          {rival && <Panel title={`${tr('Ти срещу', 'You against')} ${champion(rival.championId)?.name ?? ''}`}>
            <table className="table duel"><tbody>
              <Duel label="KDA" a={`${me.kills}/${me.deaths}/${me.assists}`} b={`${rival.kills}/${rival.deaths}/${rival.assists}`} under={[kda(me), kda(rival)]} edge={me.kills - me.deaths - rival.kills + rival.deaths} />
              <Duel label="CS" a={num(me.cs)} b={num(rival.cs)} edge={me.cs - rival.cs} />
              <Duel label={tr('Ниво', 'Level')} a={String(me.level)} b={String(rival.level)} edge={me.level - rival.level} />
            </tbody></table>
            <p className="rival-counters"><span>{tr(`Контри на ${champion(rival.championId)?.name ?? ''} за другия път`, `Counters to ${champion(rival.championId)?.name ?? ''} for next time`)}</span><CounterIcons id={rival.championId} role={rival.role} count={4} /></p>
            {pace !== null && usualCs !== undefined && <p className="muted pace">{tr(`Фармиш по ${num(pace, 1)} CS/мин. Обикновено имаш ${num(usualCs, 1)}.`, `You farm ${num(pace, 1)} CS/min. Your usual is ${num(usualCs, 1)}.`)}</p>}
          </Panel>}
          <Panel title={tr('Последни събития', 'Latest events')}>
            {!feed.length ? <p className="muted">{tr('Още нищо.', 'Nothing yet.')}</p> : <ul className="feed">{feed.map((e, i) => (
              <li key={`${e.at}-${i}`}><time>{clock(e.at)}</time>
                {e.killer ? <Champ id={e.killer} size={26} /> : null}
                <span className={e.ally ? 't-pos' : 't-neg'}>{e.kind === 'kill' ? tr('уби', 'killed') : `${e.ally ? tr('Вие взехте', 'You took') : tr('Врагът взе', 'Enemy took')} ${tr(...EVENT[e.kind])}`}</span>
                {e.kind === 'kill' && <Champ id={e.victim} size={26} />}
              </li>))}</ul>}
          </Panel>
        </div>
      </div>
    </>
  )
}

/** Rough odds from what is visible: items, farm, kills, objectives and the line-ups. */
function ChanceNow({ chance, gold: exact }: { chance: number; gold: number }) {
  const gold = Math.round(exact / 100) * 100
  return <div className="chance-now"><h2>{tr('Шанс за победа сега', 'Chance to win now')} <small>{tr('приблизително', 'approximate')}</small></h2><ChanceBar chance={chance} note={gold === 0 ? tr('Златото е горе-долу равно.', 'Gold is about even.') : tr(`Около ${num(Math.abs(gold))} злато ${gold > 0 ? 'повече за вас' : 'повече за тях'}.`, `About ${num(Math.abs(gold))} gold ${gold > 0 ? 'ahead' : 'behind'}.`)} /></div>
}

/** What to buy next, with the owned part of the build ticked off. */
function BuildNow({ b, owned }: { b: Build; owned: number[] }) {
  const { stat, champion } = useStore()
  const next = nextItem(b, owned, stat)
  const opp = b.opponentId ? champion(b.opponentId)?.name : null
  const row = (ids: number[]) => <span className="buy-row">{ids.map((id, i) => <span key={i} className={owns(owned, id, stat) ? 'owned' : id === next ? 'next' : ''}><Item id={id} size={36} />{owns(owned, id, stat) && <Check size={14} aria-label={tr('купено', 'owned')} />}</span>)}</span>
  return (
    <Panel title={opp ? tr(`Билд срещу ${opp}`, `Build against ${opp}`) : tr('Билд', 'Build')} aside={b.skillOrder.length > 0 && <span className="muted">{tr('умения', 'skills')} {b.skillOrder.join(' › ')}</span>}>
      {next && <div className="buy-next"><Item id={next} size={52} /><span><small>{tr('Купи следващо', 'Buy next')}</small><b>{stat.items[next]}</b></span></div>}
      <dl className="buy">
        <div><dt>{tr('Основни', 'Core')}</dt><dd>{row(b.core!.ids)}</dd></div>
        {b.bootOptions.length > 0 && <div><dt>{tr('Обувки', 'Boots')}</dt><dd>{row(b.bootOptions)}</dd></div>}
        {b.later.length > 0 && <div><dt>{tr('После', 'Later')}</dt><dd>{row(b.later)}</dd></div>}
      </dl>
    </Panel>
  )
}

const Duel = ({ label, a, b, edge, under }: { label: string; a: string; b: string; edge: number; under?: [string, string] }) =>
  <tr><td>{label}</td><td className="r"><b className={edge > 0 ? 't-pos' : edge < 0 ? 't-neg' : ''}>{a}</b>{under && <small>{under[0]}</small>}</td><td className="r muted">{b}{under && <small>{under[1]}</small>}</td></tr>

const Objectives = ({ count }: { count: (k: LiveEvent['kind']) => number }) =>
  <small>{count('tower')} {count('tower') === 1 ? tr('кула', 'tower') : tr('кули', 'towers')} · {count('dragon')} {count('dragon') === 1 ? tr('дракон', 'dragon') : tr('дракона', 'dragons')}{count('baron') > 0 && ` · ${count('baron')} ${tr('Барон', 'Baron')}`}</small>

function LiveRow({ p, now }: { p: LivePlayer; now: number }) {
  const { app, champion, scout } = useStore()
  const dead = p.respawnAt ? Math.max(0, Math.ceil((p.respawnAt - now) / 1000)) : 0
  return (
    <li className={p.isMe ? 'me' : ''}>
      <span className="portrait"><ChampButton id={p.championId} role={p.role} size={40} dim={dead > 0} />{dead > 0 ? <b className="disp">{dead}</b> : <i>{p.level}</i>}</span>
      <span className="live-name"><PlayerName puuid={p.puuid}>{p.isMe ? tr('Ти', 'You') : champion(p.championId)?.name ?? ''}</PlayerName><small>{p.kills}/{p.deaths}/{p.assists} · {p.cs} CS · {kda(p)}</small><SeasonLine puuid={p.isMe ? app.profile?.puuid ?? '' : p.puuid} rank={p.isMe ? app.profile?.solo : scout[p.puuid]?.rank} /></span>
      <span className="live-items">{p.items.slice(0, 7).map((id, i) => <Item key={i} id={id} size={20} />)}</span>
    </li>
  )
}

/* ---------- session and LP ---------- */
function SessionPanel() {
  const { openMatch } = useNav()
  const { app, matches, champion } = useStore()
  const s = useMemo(() => lastSession(matches.items), [matches.items])
  if (!s) return <Panel title={tr('Сесия', 'Session')}><p className="muted">{matches.loading ? tr('Зареждам мачовете…', 'Loading matches…') : tr('Още няма изиграни мачове.', 'No games played yet.')}</p></Panel>
  const lp = lpChange(app.lpHistory, s.startedAt)
  const x = buildInsights(s.matches)
  return (
    <Panel title={s.current ? tr('Тази сесия', 'This session') : tr('Последната сесия', 'Last session')} aside={<span className="muted">{ago(s.startedAt)}</span>}>
      <div className="session-stats">
        <Stat value={`${s.wins} : ${s.losses}`} label={tr('победи : загуби', 'wins : losses')} />
        {lp !== null ? <Stat value={signed(lp)} label="LP" tone={lp > 0 ? 't-pos' : lp < 0 ? 't-neg' : ''} /> : <Stat value={num(x.score, 1)} label={tr('средна оценка', 'average score')} />}
      </div>
      <div className="session-games">{s.matches.slice(0, 5).map((m) => {
        const me = m.players.find((p) => p.pid === m.me)!
        return <button key={m.gameId} className={m.win ? 'w' : 'l'} onClick={() => openMatch(m.gameId)} title={`${m.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss')} ${tr('с', 'with')} ${champion(me.championId)?.name}`} aria-label={`${m.win ? tr('Победа', 'Win') : tr('Загуба', 'Loss')} ${tr('с', 'with')} ${champion(me.championId)?.name}, ${me.kills}/${me.deaths}/${me.assists}, ${kda(me)}`}>
          <Champ id={me.championId} size={38} /><small>{me.kills}/{me.deaths}/{me.assists}</small><small>{kda(me)}</small>
        </button>
      })}</div>
    </Panel>
  )
}

