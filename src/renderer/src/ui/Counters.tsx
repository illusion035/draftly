import { tr } from '../../../shared/i18n'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { CounterRow } from '../../../shared/draft-logic'
import { versusRecords } from '../../../shared/team'
import type { CounterInfo, Role } from '../../../shared/types'
import { games, pct, ROLE_NAME, useStore } from '../data'
import { Champ, Segmented } from './parts'

/** Own words about playing against a champion; shown in the draft and in the game. */
function Note({ championId, name }: { championId: number; name: string }) {
  const { app } = useStore()
  const saved = app.book.notes[championId] ?? ''
  const [text, setText] = useState(saved)
  const latest = useRef({ text, saved })
  latest.current = { text, saved }
  // Closing the card with Esc gives no blur, so the last words are saved on the way out.
  useEffect(() => () => { const { text, saved } = latest.current; if (text.trim() !== saved) void window.draftly.setNote(championId, text) }, [championId])
  return (
    <label className="note"><span>{tr(`Твоя бележка за ${name}`, `Your note on ${name}`)}</span>
      <textarea rows={2} maxLength={600} value={text} placeholder={tr('Какво работи срещу него? Ще ти го покажа в драфта и в играта.', 'What works against it? You will see it in the draft and in the game.')} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text.trim() !== saved) void window.draftly.setNote(championId, text) }} />
    </label>
  )
}

/** Opens the counter card of a champion from anywhere. */
export const OpenCard = createContext<(championId: number, role?: Role | null) => void>(() => {})

const loaded = new Map<string, { at: number; job: Promise<CounterInfo> }>()
export function useCounters(championId: number, role: Role | null): { info: CounterInfo | null; failed: boolean } {
  const [state, set] = useState<{ info: CounterInfo | null; failed: boolean }>({ info: null, failed: false })
  useEffect(() => {
    if (!championId) return
    let live = true
    set({ info: null, failed: false })
    const key = `${championId}-${role}`
    let hit = loaded.get(key)
    if (!hit || Date.now() - hit.at > 3.6e6) { hit = { at: Date.now(), job: window.draftly.counters(championId, role) }; loaded.set(key, hit) }
    hit.job.then((info) => { if (live) set({ info, failed: false }) }, () => { loaded.delete(key); if (live) set({ info: null, failed: true }) })
    return () => { live = false }
  }, [championId, role])
  return state
}

/** A portrait that opens the counter card. */
export function ChampButton({ id, role, size, dim }: { id: number; role?: Role | null; size?: number; dim?: boolean }) {
  const { champion } = useStore()
  const open = useContext(OpenCard)
  if (!id) return <Champ id={id} size={size} />
  const text = tr(`Контри на ${champion(id)?.name}`, `Counters to ${champion(id)?.name}`)
  return <button type="button" className="champ-btn" title={text} aria-label={text} onClick={(e) => { e.stopPropagation(); open(id, role) }}><Champ id={id} size={size} dim={dim} /></button>
}

/** The strongest picks against a champion, as small portraits. */
export function CounterIcons({ id, role, count = 3 }: { id: number; role: Role | null; count?: number }) {
  const { info, failed } = useCounters(id, role)
  if (!info) return <span className="muted">{failed ? '–' : '…'}</span>
  return <span className="counter-icons">{info.hard.slice(0, count).map((c) => <ChampButton key={c.championId} id={c.championId} role={info.role} size={30} />)}{!info.hard.length && '–'}</span>
}

/** Columns above or below 50%, one per span of game length. */
export function LengthChart({ points, label }: { points: { from: number; value: number }[]; label: string }) {
  if (points.length < 2) return null
  const top = Math.max(0.04, ...points.map((p) => Math.abs(p.value - 0.5)))
  const span = (i: number) => (i === 0 ? `< ${points[1].from}` : i === points.length - 1 ? `${points[i].from}+` : `${points[i].from}–${points[i + 1].from}`)
  return (
    <figure className="lengths">
      <div role="img" aria-label={`${label}: ${points.map((p, i) => `${span(i)} ${tr('мин', 'min')} ${pct(p.value, 1)}`).join(', ')}`}>
        {points.map((p, i) => {
          const up = p.value >= 0.5, h = (Math.abs(p.value - 0.5) / top) * 34
          return <div key={p.from}><b>{pct(p.value, 1)}</b><span><i className={up ? 'pos' : 'neg'} style={{ height: Math.max(2, h), [up ? 'bottom' : 'top']: '50%' }} /></span><small>{span(i)}</small></div>
        })}
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  )
}

export function CounterList({ rows, beatsThem, role, pick }: { rows: CounterRow[]; beatsThem?: boolean; role: Role | null; pick?: (id: number) => void }) {
  const { champion, app, matches } = useStore()
  const open = useContext(OpenCard)
  const own = useMemo(() => {
    const n = new Map<number, number>()
    for (const m of matches.items) { const id = m.players.find((p) => p.pid === m.me)!.championId; n.set(id, (n.get(id) ?? 0) + 1) }
    return new Set([...[...n].filter(([, g]) => g >= 2).map(([id]) => id), ...(app.profile?.masteries ?? []).filter((m) => m.points >= 40_000).map((m) => m.championId)])
  }, [matches.items, app.profile])
  if (!rows.length) return <p className="muted">{tr('Няма достатъчно мачове.', 'Not enough games.')}</p>
  return (
    <ul className="counter-list">{rows.map((c) => {
      const rate = c.wins / c.games
      return (
        <li key={c.championId}>
          <button type="button" onClick={() => open(c.championId, role)}>
            <Champ id={c.championId} size={36} />
            <span><b>{champion(c.championId)?.name}{own.has(c.championId) && <em>{tr('твой', 'yours')}</em>}</b><small>{games(c.games)}</small></span>
            <strong>{pct(beatsThem ? 1 - rate : rate, 1)}</strong>
          </button>
          {pick && <button type="button" className="btn small" onClick={() => pick(c.championId)}>{tr('Избери', 'Pick')}</button>}
        </li>
      )
    })}</ul>
  )
}

export function CounterCard({ championId, role, close }: { championId: number; role: Role | null; close: () => void }) {
  const { champion, app, matches } = useStore()
  const [wanted, setWanted] = useState(role)
  useEffect(() => setWanted(role), [championId, role])
  const { info, failed } = useCounters(championId, wanted)
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => { setError(null); dialog.current?.scrollTo(0, 0) }, [championId])
  const name = champion(championId)?.name ?? ''
  const mine = useMemo(() => versusRecords(matches.items).find((r) => r.championId === championId), [matches.items, championId])
  const d = app.draft
  const pick = d?.canPick && !d.aram ? (id: number) => void window.draftly.chooseChampion(id, 'pick', false).then((e) => (e ? setError(e) : close())) : undefined
  return (
    <dialog ref={dialog} className="card" aria-label={tr(`Контри на ${name}`, `Counters to ${name}`)} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="card-body">
        <header>
          <Champ id={championId} size={64} />
          <div><h2 className="disp">{name}</h2><p>{info?.winRate ? tr(`${pct(info.winRate, 1)} победи`, `${pct(info.winRate, 1)} wins`) : '\u00a0'}{mine && tr(` · ти срещу него: ${mine.wins} от ${mine.games}`, ` · you against it: ${mine.wins} of ${mine.games}`)}</p></div>
          <button type="button" className="icon-btn" aria-label={tr('Затвори', 'Close')} onClick={close}><X size={18} /></button>
        </header>
        {info && info.roles.length > 1 && <Segmented label={tr('Роля', 'Role')} value={info.role!} onChange={setWanted} options={info.roles.slice(0, 4).map((r) => ({ value: r, label: ROLE_NAME[r] }))} />}
        <Note key={championId} championId={championId} name={name} />
        {error && <p className="error" role="alert">{error}</p>}
        {!info ? <p className="muted pad">{failed ? tr('Статистиките не се заредиха. Провери интернет връзката си.', 'The stats did not load. Check your internet connection.') : tr('Зареждам статистики…', 'Loading stats…')}</p> : <>
          <div className="card-lists">
            <section><h3>{tr(`Контра пикове срещу ${name}`, `Counter picks against ${name}`)}</h3><CounterList rows={info.hard} beatsThem role={info.role} pick={pick} /></section>
            <section><h3>{tr(`${name} е добър срещу`, `${name} is good against`)}</h3><CounterList rows={info.easy} role={info.role} /></section>
          </div>
          <LengthChart points={info.curve.map((c) => ({ from: c.from, value: c.rate }))} label={tr('Победи според дължината на мача в минути', 'Wins by game length in minutes')} />
        </>}
      </div>
    </dialog>
  )
}

