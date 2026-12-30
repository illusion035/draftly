import { tr } from '../../../shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { teamNotes, type LaneMatchup, type TeamCompare } from '../../../shared/team'
import type { MatchAnalysis } from '../../../shared/types'
import { games, pct, ROLE_NAME, useStore } from '../data'
import { ChampButton, LengthChart } from './Counters'
import { Panel } from './parts'

/** Compares the line-ups of a finished game; null while loading or when lanes mean nothing there. */
export function useCompare(m: MatchAnalysis): TeamCompare | null {
  const [t, set] = useState<TeamCompare | null>(null)
  useEffect(() => {
    let live = true
    set(null)
    const team = m.players.find((p) => p.pid === m.me)!.team
    if (m.mapId !== 11 || m.players.length !== 10 || m.players.some((p) => !p.role)) return
    const side = (own: boolean) => m.players.filter((p) => (p.team === team) === own).map((p) => ({ championId: p.championId, role: p.role }))
    window.draftly.compare(side(true), side(false)).then((x) => { if (live) set(x) }, () => {})
    return () => { live = false }
  }, [m])
  return t
}

/** Two shares of one bar: mine in blue, theirs in red. */
export function ChanceBar({ chance, note }: { chance: number; note?: string }) {
  // Rounded together, so the two numbers always add up to 100.
  const mine = Math.round(chance * 100)
  return (
    <div className="chance">
      <div><span><strong className="disp t-pos">{mine}%</strong> {tr('вие', 'you')}</span><span>{tr('те', 'them')} <strong className="disp t-neg">{100 - mine}%</strong></span></div>
      <span className="chance-bar" aria-hidden="true"><i className="pos" style={{ width: `${mine}%` }} /><i className="neg" /></span>
      {note && <p>{note}</p>}
    </div>
  )
}

function Matchup({ l, me }: { l: LaneMatchup; me: boolean }) {
  const { champion } = useStore()
  const rate = l.winRate ?? 0.5
  const text = l.winRate === null ? tr('няма данни', 'no data') : rate >= 0.515 ? tr(`${champion(l.ally)?.name} контрира`, `${champion(l.ally)?.name} counters`) : rate <= 0.485 ? tr(`${champion(l.enemy)?.name} контрира`, `${champion(l.enemy)?.name} counters`) : tr('равностойно', 'even')
  return (
    <div className={'lane' + (me ? ' me' : '')}>
      <span className="lane-role">{ROLE_NAME[l.role]}</span>
      <ChampButton id={l.ally} role={l.role} size={40} />
      <div className="lane-mid">
        <b className={l.winRate === null ? 'muted' : ''}>{text}</b>
        <span className="tug" aria-hidden="true"><i className={rate >= 0.5 ? 'pos' : 'neg'} style={{ width: `${Math.min(50, Math.abs(rate - 0.5) * 500)}%`, [rate >= 0.5 ? 'left' : 'right']: '50%' }} /></span>
        {l.winRate !== null && <small>{tr(`${pct(rate, 1)} победи за ${champion(l.ally)?.name}, ${games(l.games)}`, `${pct(rate, 1)} wins for ${champion(l.ally)?.name}, ${games(l.games)}`)}</small>}
      </div>
      <ChampButton id={l.enemy} role={l.role} size={40} />
    </div>
  )
}

export function TeamPanel({ t, myChampion, after }: { t: TeamCompare; myChampion?: number; /** finished game: the plan panel is not there to carry the notes */ after?: boolean }) {
  const { champion } = useStore()
  const notes = useMemo(() => teamNotes(t, (id) => champion(id)?.name ?? ''), [t, champion])
  const known = t.allies.length + t.enemies.length
  return (
    <Panel title={tr('Сравнение на отборите', 'Team comparison')} aside={known < 10 ? <span className="muted">{tr(`${known} от 10 избрани`, `${known} of 10 picked`)}</span> : undefined}>
      <div className="teams">
        <div>
          <ChanceBar chance={t.chance} note={tr('Шанс само по героите, без уменията на играчите.', 'Chance by champions only, without player skill.')} />
          {t.lanes.length > 0 && <div className="lanes">{t.lanes.map((l) => <Matchup key={l.role} l={l} me={l.ally === myChampion} />)}</div>}
        </div>
        <div>
          <LengthChart points={t.byLength.map((p) => ({ from: p.from, value: p.chance }))} label={tr('Вашият шанс според дължината на мача в минути', 'Your chance by game length in minutes')} />
          {after && <ul className="notes">{notes.map((n) => <li key={n.text} className={n.good ? 'good' : 'bad'}>{n.good ? <ThumbsUp size={16} aria-hidden="true" /> : <ThumbsDown size={16} aria-hidden="true" />}{n.text}</li>)}</ul>}
        </div>
      </div>
    </Panel>
  )
}
