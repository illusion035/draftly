import { tr, type Pair } from '../../shared/i18n'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChartNoAxesCombined, Gamepad2, ScrollText, Search, Settings as Cog, Shield, Users, X, type LucideIcon } from 'lucide-react'
import { clock, rankName, StoreContext, useBoot, useNow, useStore } from './data'
import { CounterCard, OpenCard } from './ui/Counters'
import { OpenPlayer } from './ui/Players'
import type { Role } from '../../shared/types'
import { Backdrop, useAmbient } from './ui/ambient'
import { NavContext, useNav, type Nav, type Screen } from './ui/nav'
import { Palette } from './ui/Palette'
import { tierColors } from './ui/Rank'
import { phaseName, PlayScreen, readyText } from './screens/Play'
import { ChampionsScreen, turnText } from './screens/Draft'
import { ClimbScreen } from './screens/Climb'
import { MatchesScreen } from './screens/Matches'
import { PlayerScreen } from './screens/Player'
import { PlayersScreen } from './screens/Players'
import { SettingsSheet } from './screens/Settings'

export const SCREENS: { id: Screen; label: Pair; icon: LucideIcon }[] = [
  { id: 'play', label: ['Игра', 'Play'], icon: Gamepad2 },
  { id: 'climb', label: ['Изкачване', 'Climb'], icon: ChartNoAxesCombined },
  { id: 'matches', label: ['Мачове', 'Matches'], icon: ScrollText },
  { id: 'champions', label: ['Герои', 'Champions'], icon: Shield },
  { id: 'players', label: ['Играчи', 'Players'], icon: Users }
]

export function App() {
  const { store, error, retry } = useBoot()
  if (!store) return (
    <div className="boot">
      <b className="wordmark">Draftly</b>
      {error ? <><p>{error}</p><button className="btn" onClick={retry}>{tr('Опитай пак', 'Try again')}</button></> : <p>{tr('Зареждане…', 'Loading…')}</p>}
    </div>
  )
  return <StoreContext value={store}><Shell /></StoreContext>
}

function Shell() {
  const { app, matches } = useStore()
  const [screen, showScreen] = useState<Screen>('play')
  /** opened player pages, the last one on top of the screen */
  const [players, setPlayers] = useState<string[]>([])
  const [matchId, setMatchId] = useState<number | null>(null)
  const [card, setCard] = useState<{ id: number; role: Role | null } | null>(null)
  const [over, setOver] = useState<'search' | 'settings' | null>(null)
  const player = players.at(-1)
  const own = app.profile?.puuid

  const go = useCallback((s: Screen) => { setPlayers([]); setCard(null); setOver(null); showScreen(s) }, [])
  const nav = useMemo<Nav>(() => ({
    go, openMatch: (id) => { setMatchId(id); go('matches') }, search: () => { setCard(null); setOver('search') }, settings: () => { setCard(null); setOver('settings') }
  }), [go])
  const openPlayer = useCallback((puuid: string) => {
    if (puuid === own) return go('climb')
    setCard(null); setOver(null)
    setPlayers((list) => (list.at(-1) === puuid ? list : [...list, puuid]))
  }, [own, go])
  const openCard = useCallback((id: number, role: Role | null = null) => { setOver(null); setCard({ id, role }) }, [])

  useEffect(() => { document.documentElement.lang = app.settings.language }, [app.settings.language])
  // Everything about the running game is on one screen, so it comes forward by itself when a draft or a game begins.
  const stage = app.phase === 'ChampSelect' ? 'draft' : app.phase === 'InProgress' ? 'game' : ''
  const before = useRef('')
  useEffect(() => { if (stage && stage !== before.current) go('play'); before.current = stage }, [stage, go])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return
      if (e.code === 'KeyK') { e.preventDefault(); setCard(null); setOver((o) => (o === 'search' ? null : 'search')) }
      else if (e.key === ',') { e.preventDefault(); setCard(null); setOver('settings') }
      else if (SCREENS[Number(e.key) - 1]) { e.preventDefault(); go(SCREENS[Number(e.key) - 1].id) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  // The usual champion lights the app until something more current does.
  const latest = matches.items[0]
  useAmbient(!stage && !player ? latest?.players.find((p) => p.pid === latest.me)?.championId ?? app.profile?.masteries[0]?.championId : 0)
  const [a, b] = tierColors(app.profile?.solo?.tier)

  return (
    <NavContext value={nav}><OpenPlayer value={openPlayer}><OpenCard value={openCard}>
    <Backdrop />
    <div className="shell" style={{ '--a': a, '--b': b } as CSSProperties}>
      <aside className="rail">
        <nav aria-label={tr('Основно меню', 'Main menu')}>
          {SCREENS.map(({ id, label, icon: Icon }, i) => (
            <button key={id} type="button" aria-current={!player && screen === id ? 'page' : undefined} title={`Ctrl+${i + 1}`} onClick={() => go(id)}>
              <Icon size={22} aria-hidden="true" /><span>{tr(...label)}</span>
            </button>
          ))}
        </nav>
        <button type="button" className="rail-cog" title="Ctrl+," onClick={nav.settings}><Cog size={21} aria-hidden="true" /><span>{tr('Настройки', 'Settings')}</span></button>
      </aside>
      <header className="top">
        <button type="button" className="find" onClick={nav.search}><Search size={17} aria-hidden="true" /><span>{tr('Играч, герой, действие', 'Player, champion, action')}</span><kbd>Ctrl K</kbd></button>
        <Island quiet={!player && screen === 'play'} />
        <Me />
      </header>
      <main key={`${player ?? screen}-${app.settings.language}`}>
        {player ? <PlayerScreen puuid={player} back={() => setPlayers((l) => l.slice(0, -1))} /> : <>
          {screen === 'play' && <PlayScreen />}
          {screen === 'climb' && <ClimbScreen />}
          {screen === 'matches' && <MatchesScreen selected={matchId} select={setMatchId} />}
          {screen === 'champions' && <ChampionsScreen />}
          {screen === 'players' && <PlayersScreen />}
        </>}
      </main>
      {card && <CounterCard championId={card.id} role={card.role} close={() => setCard(null)} />}
      {over === 'search' && <Palette close={() => setOver(null)} />}
      {over === 'settings' && <SettingsSheet close={() => setOver(null)} />}
    </div>
    </OpenCard></OpenPlayer></NavContext>
  )
}

/** The user's rank, always in sight; leads to the way up. */
function Me() {
  const { app, stat } = useStore()
  const p = app.profile
  const { go } = useNav()
  if (!p) return <span className="me-chip" />
  return (
    <button type="button" className="me-chip" title={`${p.gameName}#${p.tagLine}`} onClick={() => go('climb')}>
      <img src={`https://ddragon.leagueoflegends.com/cdn/${stat.version}/img/profileicon/${p.iconId}.png`} alt="" />
      <span><b>{p.gameName}</b><small>{p.solo ? `${rankName(p.solo)} · ${p.solo.lp} LP` : tr('Без ранк', 'Unranked')}</small></span>
    </button>
  )
}

/**
 * Says where the player is right now and grows when something needs an answer.
 * `quiet`: the play screen already shows the details, so only the state is named.
 */
function Island({ quiet }: { quiet: boolean }) {
  const { app } = useStore()
  const { go } = useNav()
  const rc = app.readyCheck
  const since = app.phase === 'Matchmaking' ? app.play.search?.startedAt : app.phase === 'InProgress' ? app.live?.startedAt : undefined
  const until = app.phase === 'ChampSelect' ? app.draft?.endsAt : undefined
  const now = useNow(!quiet && (!!since || !!until || rc?.state === 'pending'))
  const kills = (ally: boolean) => app.live!.players.filter((p) => p.ally === ally).reduce((t, p) => t + p.kills, 0)
  const time = quiet ? '' : since ? clock(Math.max(0, now - since) / 1000) : until ? clock(Math.max(0, until - now) / 1000) : ''
  const alert = !quiet && !!rc
  const text = !app.connected ? tr('Чака League клиента', 'Waiting for League') : alert ? readyText(rc, now) : app.phase === 'ChampSelect' && app.draft && !quiet ? turnText(app.draft) : phaseName(app.phase)
  const busy = ['Matchmaking', 'ReadyCheck', 'ChampSelect', 'InProgress'].includes(app.phase)
  return (
    <div className={`island${alert ? ' alert' : ''}${!quiet && app.draft?.turn ? ' turn' : ''}`} role="status">
      <button type="button" className="island-main" onClick={() => go('play')}>
        <i className={!app.connected ? 'off' : busy ? 'busy' : ''} aria-hidden="true" /><span>{text}</span>
        {!quiet && app.phase === 'InProgress' && app.live && <b><span className="t-pos">{kills(true)}</span> : <span className="t-neg">{kills(false)}</span></b>}
        {time && <time>{time}</time>}
      </button>
      {alert && rc.state !== 'accepted' && <>
        <button type="button" className="btn small primary" onClick={() => void window.draftly.acceptNow()}>{tr('Приеми', 'Accept')}</button>
        {rc.state === 'pending' && <button type="button" className="btn small" onClick={() => void window.draftly.skipAccept()}>{tr('Не приемай', 'Don\'t accept')}</button>}
      </>}
      {!quiet && app.phase === 'Matchmaking' && <button type="button" className="icon-btn" title={tr('Спри търсенето', 'Stop the queue')} aria-label={tr('Спри търсенето', 'Stop the queue')} onClick={() => void window.draftly.stopQueue()}><X size={16} /></button>}
    </div>
  )
}
