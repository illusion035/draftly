import { tr } from '../../../shared/i18n'
import { useContext, useMemo, type ReactNode } from 'react'
import { NotebookPen, Swords, Target, ThumbsDown, ThumbsUp } from 'lucide-react'
import { lanePlan, liveGoal } from '../../../shared/climb'
import { nextGoal, type Goal } from '../../../shared/coach'
import { buildInsights } from '../../../shared/insights'
import { teamNotes, type TeamCompare } from '../../../shared/team'
import type { LiveGame, Role } from '../../../shared/types'
import { useStore } from '../data'
import { OpenCard } from './Counters'
import { Panel } from './parts'

export function useGoal(): Goal | null {
  const { matches } = useStore()
  return useMemo(() => {
    const rift = matches.items.filter((m) => m.mapId === 11 && !m.remake)
    return nextGoal(buildInsights(rift), rift)
  }, [matches.items])
}

export function Hits({ hits }: { hits: boolean[] }) {
  if (!hits.length) return null
  const done = hits.filter(Boolean).length
  return <div className="hits" role="img" aria-label={tr(`Изпълнена в ${done} от последните ${hits.length} мача`, `Met in ${done} of the last ${hits.length} games`)}>{hits.map((h, i) => <i key={i} className={h ? 'hit' : ''} />)}<span>{tr(`${done} от последните ${hits.length}`, `${done} of the last ${hits.length}`)}</span></div>
}

/** Everything worth keeping in mind for this one game, in the order it matters. */
export function PlanPanel({ teams, champ, role, opponentId, game }: { teams: TeamCompare | null; champ: number; role: Role | null; opponentId: number | null; game?: { g: LiveGame; seconds: number } }) {
  const { champion, app } = useStore()
  const openCard = useContext(OpenCard)
  const goal = useGoal()
  const name = (id: number) => champion(id)?.name ?? ''
  const lane = lanePlan(teams, champ, role, name)
  const notes = useMemo(() => (teams ? teamNotes(teams, name).slice(0, 4) : []), [teams, champion])
  const status = goal && game ? liveGoal(goal, game.g, game.seconds) : null
  const note = opponentId ? app.book.notes[opponentId] : undefined
  if (!lane && !goal && !notes.length && !opponentId) return null
  const Line = ({ icon, title, tone, children }: { icon: ReactNode; title: string; tone?: string; children: ReactNode }) => <li className={tone}>{icon}<div><h3>{title}</h3>{children}</div></li>
  return (
    <Panel title={tr('План за мача', 'Game plan')} className="plan">
      <ul>
        {lane && <Line icon={<Swords size={19} aria-hidden="true" />} title={tr('Лейн', 'Lane')} tone={lane.tone}><p>{lane.text}</p></Line>}
        {goal && <Line icon={<Target size={19} aria-hidden="true" />} title={goal.title}><p>{goal.how}</p>{status && <p className={status.ok ? 't-pos' : 't-neg'}><b>{status.text}</b></p>}</Line>}
        {opponentId && <Line icon={<NotebookPen size={19} aria-hidden="true" />} title={tr(`Твоя бележка за ${name(opponentId)}`, `Your note on ${name(opponentId)}`)}>{note && <p className="note-text">{note}</p>}<button type="button" className="text-btn" onClick={() => openCard(opponentId, role)}>{note ? tr('Промени', 'Change') : tr('Запиши какво работи срещу него', 'Write down what works against them')}</button></Line>}
      </ul>
      {notes.length > 0 && <ul className="notes">{notes.map((n) => <li key={n.text} className={n.good ? 'good' : 'bad'}>{n.good ? <ThumbsUp size={16} aria-hidden="true" /> : <ThumbsDown size={16} aria-hidden="true" />}{n.text}</li>)}</ul>}
    </Panel>
  )
}
