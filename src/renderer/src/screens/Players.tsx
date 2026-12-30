import { tr } from '../../../shared/i18n'
import { useContext, useMemo } from 'react'
import { Pin, Search } from 'lucide-react'
import { peopleMet, type Met } from '../../../shared/climb'
import { ago, games, useStore } from '../data'
import { useNav } from '../ui/nav'
import { Champ, Panel } from '../ui/parts'
import { OpenPlayer } from '../ui/Players'

export function PlayersScreen() {
  const { app, matches, stat, champion } = useStore()
  const open = useContext(OpenPlayer)
  const { search } = useNav()
  const met = useMemo(() => peopleMet(matches.items), [matches.items])
  const last = matches.items.find((m) => !m.remake)
  const lastIds = new Set(last?.players.map((p) => p.puuid))
  const inLast = met.filter((p) => lastIds.has(p.puuid) && p.at === last?.createdAt)
  const often = met.filter((p) => p.with.games + p.against.games >= 2).sort((a, b) => b.with.games + b.against.games - a.with.games - a.against.games).slice(0, 8)
  const book = [...app.book.players].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at)
  const record = (p: Met) => [
    p.with.games > 0 && tr(`с теб ${p.with.wins} от ${games(p.with.games)}`, `with you ${p.with.wins} of ${games(p.with.games)}`),
    p.against.games > 0 && tr(`срещу теб си взел ${p.against.wins} от ${p.against.games}`, `against you: you won ${p.against.wins} of ${p.against.games}`)
  ].filter(Boolean).join(' · ')
  return (
    <div className="page">
      <header className="page-head"><h1>{tr('Играчи', 'Players')}</h1><button type="button" className="btn primary" onClick={search}><Search size={18} aria-hidden="true" />{tr('Намери играч', 'Find a player')}</button></header>
      <p className="lead">{tr('Дивизия, winrate, герои и пълна история на всеки. Цъкни име и тук, и навсякъде другаде в приложението.', 'Division, win rate, champions and full history of anyone. Click a name here or anywhere else in the app.')}</p>
      <Panel title={tr('Закачени и гледани', 'Pinned and viewed')}>
        {!book.length ? <p className="muted">{tr('Отвори нечий профил и той ще остане тук. Закачи го, за да е винаги най-отпред.', 'Open someone\'s profile and it stays here. Pin it to keep it first.')}</p> :
          <ul className="people">{book.map((p) => <li key={p.puuid}>
            <button type="button" onClick={() => open(p.puuid)}><img src={`https://ddragon.leagueoflegends.com/cdn/${stat.version}/img/profileicon/${p.iconId}.png`} alt="" /><span><b>{p.name}</b><small>#{p.tag} · {ago(p.at)}</small></span></button>
            <button type="button" className="icon-btn" aria-pressed={p.pinned} aria-label={p.pinned ? tr(`Откачи ${p.name}`, `Unpin ${p.name}`) : tr(`Закачи ${p.name}`, `Pin ${p.name}`)} onClick={() => void window.draftly.pinPlayer(p.puuid, !p.pinned)}><Pin size={17} /></button>
          </li>)}</ul>}
      </Panel>
      {last && inLast.length > 0 && <Panel title={tr('От последния ти мач', 'From your last game')} aside={<span className="muted">{ago(last.createdAt)}</span>}>
        <div className="sides">{[true, false].map((ally) => <div key={String(ally)}><h3>{ally ? tr('Твоят отбор', 'Your team') : tr('Враговете', 'Enemies')}</h3><ul className="people one">{inLast.filter((p) => p.ally === ally).map((p) => <li key={p.puuid}><button type="button" onClick={() => open(p.puuid)}><Champ id={p.championId} size={42} /><span><b>{p.name}</b><small>{champion(p.championId)?.name}</small></span></button></li>)}</ul></div>)}</div>
      </Panel>}
      {often.length > 0 && <Panel title={tr('Срещаш ги често', 'You meet them often')}>
        <ul className="people">{often.map((p) => <li key={p.puuid}><button type="button" onClick={() => open(p.puuid)}><Champ id={p.championId} size={42} /><span><b>{p.name}</b><small>{record(p)}</small></span></button></li>)}</ul>
      </Panel>}
    </div>
  )
}
