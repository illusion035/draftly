import { tr } from '../../../shared/i18n'
import { useContext, useEffect, useMemo } from 'react'
import { ChevronDown } from 'lucide-react'
import { isMonster, SMURF_LABEL, smurfPlan, smurfReport, type SmurfReport } from '../../../shared/smurf'
import type { Player, PlayerFacts, Role } from '../../../shared/types'
import { kda, num, pct, rankName, useStore } from '../data'
import { Champ, Panel } from './parts'
import { OpenPlayer } from './Players'

export interface Suspect {
  puuid: string
  championId: number
  ally: boolean
  role: Role | null
  name?: string
  /** result of the finished game on screen */
  game?: Pick<Player, 'kills' | 'deaths' | 'assists' | 'role'>
}

/** Loads facts for these players (enemies first) and returns a report for everyone already known. */
export function useSmurfs(list: Suspect[]): Map<string, SmurfReport> {
  const { scout } = useStore()
  const key = [...list].sort((a, b) => Number(a.ally) - Number(b.ally)).map((p) => p.puuid).filter(Boolean).join()
  useEffect(() => { if (key) void window.draftly.scout(key.split(',')) }, [key])
  return useMemo(() => new Map(list.flatMap((p) => (scout[p.puuid]?.games ? [[p.puuid, smurfReport(scout[p.puuid], p.game)] as const] : []))), [scout, list])
}

export function SmurfPanel({ list, reports, myRole, live }: { list: Suspect[]; reports: Map<string, SmurfReport>; myRole: Role | null; live?: boolean }) {
  const { scout } = useStore()
  const known = list.filter((p) => reports.has(p.puuid))
  const hidden = list.filter((p) => !p.puuid).length
  const waiting = list.length - hidden - known.length
  const sorted = [...known].sort((a, b) => reports.get(b.puuid)!.percent - reports.get(a.puuid)!.percent)
  const flagged = sorted.filter((p) => reports.get(p.puuid)!.verdict !== 'clean')
  const clean = sorted.filter((p) => reports.get(p.puuid)!.verdict === 'clean')
  const threat = live && flagged.find((p) => !p.ally && reports.get(p.puuid)!.percent >= 60)
  if (!list.length) return null
  return (
    <Panel title={tr('Смърф детектор', 'Smurf detector')} aside={<span className="muted" role="status">{waiting > 0 ? tr(`Проверявам още ${waiting}…`, `Checking ${waiting} more…`) : tr('по последните им 20 мача', 'from their last 20 games')}</span>}>
      {flagged.map((p) => <Row key={p.puuid} p={p} r={reports.get(p.puuid)!} f={scout[p.puuid]} open={flagged.length === 1} />)}
      {!flagged.length && waiting === 0 && known.length > 0 && <p className="smurf-none">{tr('Няма смърфове. Играта е честна, без оправдания. 😄', 'No smurfs. Fair game, no excuses. 😄')}</p>}
      {threat && <p className="smurf-plan"><b>{tr('Как да го бием:', 'How to beat them:')}</b> {smurfPlan(myRole)}</p>}
      {clean.length > 0 && <details className="smurf-clean">
        <summary>{flagged.length ? tr('Останалите', 'The other') : tr('Всички', 'All')} ({clean.length}) {tr('не изглеждат смърфове', 'don\'t look like smurfs')}<ChevronDown size={16} aria-hidden="true" /></summary>
        {clean.map((p) => <Row key={p.puuid} p={p} r={reports.get(p.puuid)!} f={scout[p.puuid]} />)}
      </details>}
      {hidden > 0 && <p className="muted smurf-hidden">{hidden === 1 ? tr('Един играч е скрил името си', 'One player hid their name') : tr(`${hidden} играчи са скрили името си`, `${hidden} players hid their names`)} {tr('и няма как да се провери.', 'and can\'t be checked.')}</p>}
    </Panel>
  )
}

function Row({ p, r, f, open }: { p: Suspect; r: SmurfReport; f: PlayerFacts; open?: boolean }) {
  const { champion } = useStore()
  const openPlayer = useContext(OpenPlayer)
  const c = champion(p.championId)?.name
  return (
    <details className={`smurf ${r.verdict === 'smurf' ? 'smurf-hot' : r.verdict}`} open={open}>
      <summary>
        <Champ id={p.championId} size={40} />
        <span className="smurf-who"><b>{p.name ?? c}</b><small>{p.ally ? tr('твоят отбор', 'your team') : tr('враг', 'enemy')} · {tr('ниво', 'level')} {f.level}{f.rank ? ` · ${rankName(f.rank)}` : tr(' · без ранк', ' · unranked')}</small></span>
        <span className="smurf-bar" aria-hidden="true"><i style={{ width: `${r.percent}%` }} /></span>
        <span className="smurf-pct"><strong className="disp">{r.percent}%</strong><small>{tr(...SMURF_LABEL[r.verdict])}</small></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="smurf-body">
        <div>
          {r.sample ? <p><b>{r.sample.wins} {tr('от', 'of')} {r.sample.games}</b> {tr('победи', 'won')} ({pct(r.sample.winRate)}), KDA <b>{num(r.sample.kda, 1)}</b>, {tr('разгромни мачове', 'crushing games')}: <b>{r.sample.monster}</b></p> : <p>{tr('Няма скорошни мачове на Summoner\'s Rift.', 'No recent Summoner\'s Rift games.')}</p>}
          {r.reasons.length > 0 && <ul>{r.reasons.map((t) => <li key={t}>{t}</li>)}</ul>}
          {r.against.length > 0 && <p className="muted">{tr('Против', 'Against it')}: {r.against.join('; ').toLowerCase().replaceAll('kda', 'KDA')}.</p>}
        </div>
        {f.games && f.games.length > 0 && <div className="smurf-games">{f.games.slice(0, 10).map((g, i) => (
          <span key={i} className={`${g.win ? 'w' : 'l'}${isMonster(g) ? ' monster' : ''}`} title={`${champion(g.championId)?.name}: ${g.win ? tr('победа', 'win') : tr('загуба', 'loss')}`}><Champ id={g.championId} size={30} /><small>{g.kills}/{g.deaths}/{g.assists}</small><small>{kda(g)}</small></span>
        ))}</div>}
        <button type="button" className="btn small smurf-open" onClick={() => openPlayer(p.puuid)}>{tr('Профил и всички мачове', 'Profile and all matches')}</button>
      </div>
    </details>
  )
}
