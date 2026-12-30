import { tr, type Pair } from '../../../shared/i18n'
import { useId, useMemo, useState } from 'react'
import { BUCKET, BUCKETS, deathReport, inPhase, isMistake, MISTAKE_TEXT, ZONE_NAME, zoneOf, type Case, type MistakeId, type Phase } from '../../../shared/deaths'
import type { Death, MatchAnalysis } from '../../../shared/types'
import { ago, clock, games, num, pct, useStore } from '../data'
import { useNav } from './nav'
import { Champ, Panel, Segmented } from './parts'

const LOST: Record<NonNullable<Death['lost']>, Pair> = { dragon: ['дракон', 'a dragon'], baron: ['Барон', 'Baron'], herald: ['Herald', 'Herald'], grubs: ['Void Grubs', 'Void Grubs'], atakhan: ['Atakhan', 'Atakhan'] }
const place = (d: Death) => tr(...ZONE_NAME[zoneOf(d)])
const S = 400

/** The own base is always bottom left. Dots that are not picked stay faint, so the picture keeps its shape. */
function DeathMap({ list, picked, label, numbered, onOpen, title }: { list: Case[]; picked: (c: Case) => boolean; label: string; numbered?: boolean; onOpen?: (c: Case) => void; title: (c: Case) => string }) {
  const { stat } = useStore()
  const id = useId()
  const on = list.filter(picked)
  return (
    <figure className="death-map">
      <img src={`https://ddragon.leagueoflegends.com/cdn/${stat.version}/img/map/map11.png`} alt="" />
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={label}>
        <defs><radialGradient id={id}><stop className="heat-in" /><stop offset="1" className="heat-out" /></radialGradient></defs>
        {!numbered && on.map((c, i) => <circle key={i} cx={c.d.x * S} cy={(1 - c.d.y) * S} r="24" fill={`url(#${id})`} />)}
        {list.map((c, i) => {
          const x = c.d.x * S, y = (1 - c.d.y) * S, lit = picked(c)
          return numbered
            ? <g key={i} className="death-no"><circle cx={x} cy={y} r="11" /><text x={x} y={y + 4.5} textAnchor="middle">{i + 1}</text><title>{title(c)}</title></g>
            : <circle key={i} cx={x} cy={y} r={lit ? 3.4 : 2} className={lit ? 'death on' : 'death'} onClick={lit && onOpen ? () => onOpen(c) : undefined}>{lit && <title>{title(c)}</title>}</circle>
        })}
        <text x="14" y={S - 12} className="base-name">{tr('ти', 'you')}</text><text x={S - 14} y="22" textAnchor="end" className="base-name">{tr('те', 'them')}</text>
      </svg>
    </figure>
  )
}

function useNames() {
  const { champion } = useStore()
  const names = (c: Case) => c.d.by.map((pid) => champion(c.m.players.find((p) => p.pid === pid)?.championId ?? 0)?.name).filter(Boolean).join(', ')
  return (c: Case) => `${clock(c.d.at)}, ${place(c.d)}${names(c) ? tr(`, от ${names(c)}`, `, by ${names(c)}`) : ''}`
}

/** Where and when the player dies, and what repeats more often than for the role opponents. */
export function DeathsPanel({ list }: { list: MatchAnalysis[] }) {
  const { champion } = useStore()
  const { openMatch } = useNav()
  const describe = useNames()
  const r = useMemo(() => deathReport(list), [list])
  const [phase, setPhase] = useState<Phase>('all')
  const [mistake, setMistake] = useState<MistakeId | null>(null)
  if (!r || !r.cases.length) return null
  const chosen = r.mistakes.some((x) => x.id === mistake) ? mistake : null
  const roleOf = (m: MatchAnalysis) => m.players.find((p) => p.pid === m.me)!.role
  const picked = (c: Case) => inPhase(c.d, phase) && (!chosen || isMistake(chosen, c, roleOf(c.m)))
  const count = r.cases.filter(picked).length
  const zones = r.zones.map((z) => ({ zone: z.zone, count: r.cases.filter((c) => picked(c) && zoneOf(c.d) === z.zone).length })).filter((z) => z.count).sort((a, b) => b.count - a.count).slice(0, 5)
  const mine = (c: Case) => champion(c.m.players.find((p) => p.pid === c.m.me)!.championId)?.name
  return (
    <Panel title={tr('Карта на смъртите', 'Death map')} aside={<span className="muted">{tr(`${num(r.perGame, 1)} на мач, опонентите ти ${num(r.rivalPerGame, 1)}`, `${num(r.perGame, 1)} per game, your opponents ${num(r.rivalPerGame, 1)}`)}</span>}>
      <div className="deaths">
        <div className="death-side">
          <DeathMap list={r.cases} picked={picked} onOpen={(c) => openMatch(c.m.gameId)} title={(c) => `${describe(c)}\n${mine(c)}, ${ago(c.m.createdAt)}`}
            label={tr(`${count} смърти на картата. ${zones.map((z) => `${tr(...ZONE_NAME[z.zone])}: ${z.count}`).join(', ')}`, `${count} deaths on the map. ${zones.map((z) => `${tr(...ZONE_NAME[z.zone])}: ${z.count}`).join(', ')}`)} />
          <Segmented label={tr('Част от мача', 'Part of the game')} value={phase} onChange={setPhase} options={[{ value: 'all', label: tr('Цял мач', 'Whole game') }, { value: 'lane', label: tr('до 14 мин', 'to 14 min') }, { value: 'mid', label: '14–25' }, { value: 'late', label: tr('след 25', 'after 25') }]} />
          <p className="fine">{tr('Твоята база винаги е долу вляво. Цъкни точка, за да отвориш мача.', 'Your base is always bottom left. Click a dot to open the game.')}</p>
        </div>
        <div className="death-facts">
          <section>
            <h3>{tr('Повтарящи се грешки', 'Repeated mistakes')}</h3>
            {!r.mistakes.length ? <p className="muted">{tr('Няма грешка, която да повтаряш по-често от опонентите си.', 'There is no mistake you repeat more often than your opponents.')}</p> : <ul className="mistakes">{r.mistakes.slice(0, 4).map((x) => (
              <li key={x.id}><button type="button" aria-pressed={chosen === x.id} onClick={() => setMistake(chosen === x.id ? null : x.id)}>
                <strong className="disp">{x.count}</strong>
                <span><b>{tr(...MISTAKE_TEXT[x.id].title)}</b><small>{tr(`${num(x.perGame, 1)} на мач, опонентите ти ${num(x.rivalPerGame, 1)}`, `${num(x.perGame, 1)} per game, your opponents ${num(x.rivalPerGame, 1)}`)}</small><span>{tr(...MISTAKE_TEXT[x.id].tip)}</span></span>
              </button></li>))}</ul>}
          </section>
          <section>
            <h3>{tr('Къде', 'Where')}{(chosen || phase !== 'all') && <small> {tr(`в избраните ${count}`, `in the ${count} selected`)}</small>}</h3>
            {!zones.length ? <p className="muted">{tr('Няма такива смърти.', 'No such deaths.')}</p> : <ul className="zones">{zones.map((z) => <li key={z.zone}><span>{tr(...ZONE_NAME[z.zone])}</span><i><b style={{ width: `${(z.count / zones[0].count) * 100}%` }} /></i><b>{z.count}</b><small>{pct(z.count / count)}</small></li>)}</ul>}
          </section>
          <When curve={r.curve} />
        </div>
      </div>
      <p className="fine">{tr(`От ${games(r.games)}. Числото вляво е броят смърти; една смърт може да е в повече от една грешка.`, `From ${games(r.games)}. The number on the left is the count of deaths; one death can be part of several mistakes.`)}</p>
    </Panel>
  )
}

function When({ curve }: { curve: { me: number; rival: number }[] }) {
  const max = Math.max(...curve.flatMap((c) => [c.me, c.rival]), 0.1)
  const worst = curve.reduce((w, c, i) => (c.me - c.rival > curve[w].me - curve[w].rival ? i : w), 0)
  const bad = curve[worst].me > curve[worst].rival * 1.2
  const span = (i: number) => (i === BUCKETS - 1 ? `${i * BUCKET}+` : `${i * BUCKET}–${(i + 1) * BUCKET}`)
  return (
    <section>
      <h3>{tr('Кога', 'When')}</h3>
      <div className="when">{curve.map((c, i) => {
        const text = tr(`Минути ${span(i)}: ти ${num(c.me, 1)}, опонентите ${num(c.rival, 1)} смърти на 5 минути`, `Minutes ${span(i)}: you ${num(c.me, 1)}, opponents ${num(c.rival, 1)} deaths per 5 minutes`)
        return <div key={i} title={text} aria-label={text} role="img" className={bad && i === worst ? 'worst' : ''}><span><i className="mine" style={{ height: `${(c.me / max) * 100}%` }} /><i className="rival" style={{ height: `${(c.rival / max) * 100}%` }} /></span><small>{span(i)}</small></div>
      })}</div>
      <p className="legend"><span><i className="mine" />{tr('ти', 'you')}</span><span><i className="rival" />{tr('опонентите', 'opponents')}</span>{tr('смърти на 5 минути игра', 'deaths per 5 minutes of play')}</p>
      {bad && <p>{tr(`Най-много изоставаш в минути ${span(worst)}: ${num(curve[worst].me, 1)} срещу ${num(curve[worst].rival, 1)}.`, `You fall behind most in minutes ${span(worst)}: ${num(curve[worst].me, 1)} against ${num(curve[worst].rival, 1)}.`)}</p>}
    </section>
  )
}

/** The deaths of one game in order, with what each of them cost. */
export function MatchDeathsPanel({ m }: { m: MatchAnalysis }) {
  const describe = useNames()
  const list = (m.deaths?.me ?? []).map((d, i, all): Case => ({ d, m, prev: all[i - 1] ?? null }))
  if (!list.length || m.remake) return null
  return (
    <Panel title={tr('Къде умря', 'Where you died')} aside={<span className="muted">{tr('твоята база е долу вляво', 'your base is bottom left')}</span>}>
      <div className="deaths one">
        <DeathMap list={list} picked={() => true} numbered title={describe} label={tr('Смъртите ти на картата', 'Your deaths on the map')} />
        <ol className="death-list">{list.map((c, i) => (
          <li key={i}><em>{i + 1}</em><time>{clock(c.d.at)}</time>
            <span>{place(c.d)}{c.d.lost && <small className="t-neg">{tr(`след това взеха ${tr(...LOST[c.d.lost])}`, `then they took ${tr(...LOST[c.d.lost])}`)}</small>}</span>
            <span className="death-by">{c.d.by.map((pid) => <Champ key={pid} id={m.players.find((p) => p.pid === pid)!.championId} size={26} />)}</span>
          </li>))}</ol>
      </div>
    </Panel>
  )
}
