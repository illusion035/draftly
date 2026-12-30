import { tr } from '../../../shared/i18n'
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Search, UserSearch, Zap } from 'lucide-react'
import { peopleMet } from '../../../shared/climb'
import { useStore } from '../data'
import { SCREENS } from '../App'
import { OpenCard } from './Counters'
import { useNav } from './nav'
import { Champ } from './parts'
import { OpenPlayer } from './Players'

interface Row { id: string; group: string; title: string; note?: string; icon: ReactNode; run: () => void | Promise<string | null> }

/** One field for everything: players, champions, screens and switches. */
export function Palette({ close }: { close: () => void }) {
  const { app, stat, matches } = useStore()
  const { go, settings } = useNav()
  const openCard = useContext(OpenCard)
  const openPlayer = useContext(OpenPlayer)
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  const met = useMemo(() => peopleMet(matches.items), [matches.items])

  const rows = useMemo<Row[]>(() => {
    const q = text.trim().toLowerCase()
    const hit = (...names: string[]) => names.some((n) => n.toLowerCase().includes(q))
    const PLAYERS = tr('Играчи', 'Players'), CHAMPS = tr('Герои', 'Champions'), DO = tr('Действия', 'Actions')
    const known = [
      ...[...app.book.players].sort((a, b) => Number(b.pinned) - Number(a.pinned)).map((p) => ({ puuid: p.puuid, name: p.name, tag: p.tag, note: p.pinned ? tr('закачен', 'pinned') : tr('гледан наскоро', 'viewed recently') })),
      ...(q ? met.filter((m) => !app.book.players.some((p) => p.puuid === m.puuid)).map((m) => ({ puuid: m.puuid, name: m.name, tag: m.tag, note: tr('от мачовете ти', 'from your matches') })) : [])
    ].filter((p) => !q || hit(`${p.name}#${p.tag}`)).slice(0, q ? 5 : 4)
    const players: Row[] = known.map((p) => ({ id: p.puuid, group: PLAYERS, title: `${p.name}#${p.tag}`, note: p.note, icon: <UserSearch size={20} />, run: () => openPlayer(p.puuid) }))
    const champs: Row[] = !q || q.includes('#') ? [] : stat.champions.filter((c) => hit(c.name, c.key, c.name.replace(/[^a-z]/gi, ''))).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q))).slice(0, 5)
      .map((c) => ({ id: `c${c.id}`, group: CHAMPS, title: c.name, note: tr('контри, бележка', 'counters, note'), icon: <Champ id={c.id} size={28} />, run: () => openCard(c.id) }))
    const s = app.settings
    const flip = (id: string, on: boolean, name: string, patch: Partial<typeof s>): Row => ({ id, group: DO, title: on ? tr(`Изключи: ${name}`, `Turn off: ${name}`) : tr(`Включи: ${name}`, `Turn on: ${name}`), icon: <Zap size={20} />, run: () => { void window.draftly.setSettings(patch) } })
    const actions: Row[] = [
      ...SCREENS.map((x) => ({ id: x.id, group: DO, title: tr(`Отвори ${tr(...x.label)}`, `Open ${tr(...x.label)}`), icon: <x.icon size={20} />, run: () => go(x.id) })),
      ...(app.phase === 'Matchmaking' ? [{ id: 'stop', group: DO, title: tr('Спри търсенето', 'Stop the queue'), icon: <Zap size={20} />, run: () => window.draftly.stopQueue() }] : []),
      flip('accept', s.autoAccept, tr('автоматично приемане', 'automatic accepting'), { autoAccept: !s.autoAccept }),
      flip('runes', s.autoRunes, tr('автоматични руни', 'automatic runes'), { autoRunes: !s.autoRunes }),
      flip('items', s.autoItems, tr('автоматичен билд', 'automatic build'), { autoItems: !s.autoItems }),
      flip('spells', s.autoSpells, tr('автоматични спелове', 'automatic spells'), { autoSpells: !s.autoSpells }),
      { id: 'settings', group: DO, title: tr('Отвори Настройки', 'Open Settings'), icon: <ArrowRight size={20} />, run: settings }
    ].filter((r) => (q ? hit(r.title) : r.id === 'accept'))
    const find: Row[] = q && app.connected ? [{
      id: 'find', group: PLAYERS, title: tr(`Намери играч „${text.trim()}“`, `Find player “${text.trim()}”`), note: q.includes('#') ? undefined : tr('без #TAG търси в твоя регион', 'without #TAG your own region is used'), icon: <Search size={20} />,
      run: async () => {
        const r = await window.draftly.findPlayer(text).catch(() => ({ error: tr('Търсенето не успя. Опитай пак.', 'The search failed. Try again.') }))
        if ('error' in r) return r.error
        openPlayer(r.puuid)
        return null
      }
    }] : []
    // A full Riot ID can only mean a player; otherwise a champion is the likelier wish.
    return q.includes('#') ? [...players, ...find] : [...champs, ...players, ...actions, ...find]
  }, [text, app, met, stat, go, settings, openCard, openPlayer])

  const at = Math.min(active, rows.length - 1)
  const run = async (r: Row | undefined) => {
    if (!r || busy) return
    setError('')
    const job = r.run()
    if (job) { setBusy(true); const e = await job; setBusy(false); if (e) return setError(e) }
    if (r.id !== 'settings') close()
  }
  return (
    <dialog ref={dialog} className="palette" aria-label={tr('Търсене', 'Search')} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="palette-field"><Search size={21} aria-hidden="true" />
        <input autoFocus value={text} role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={rows[at] ? `row-${rows[at].id}` : undefined} spellCheck={false} maxLength={60}
          aria-label={tr('Търси играч, герой или действие', 'Find a player, champion or action')} placeholder={tr('Име#TAG, герой или действие', 'Name#TAG, champion or action')}
          onChange={(e) => { setText(e.target.value); setActive(0); setError('') }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(rows.length - 1, at + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, at - 1)) }
            else if (e.key === 'Enter') { e.preventDefault(); void run(rows[at]) }
          }} />
        {busy && <small>{tr('Търся…', 'Searching…')}</small>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <ul id="palette-list" role="listbox">{rows.map((r, i) => (
        <li key={r.id} role="presentation">
          {rows[i - 1]?.group !== r.group && <h3>{r.group}</h3>}
          <div id={`row-${r.id}`} role="option" aria-selected={i === at} className="palette-row" ref={i === at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined} onPointerMove={() => i !== at && setActive(i)} onClick={() => void run(r)}>
            <span aria-hidden="true">{r.icon}</span><b>{r.title}</b>{r.note && <small>{r.note}</small>}
          </div>
        </li>
      ))}</ul>
      {!rows.length && <p className="muted pad">{app.connected ? tr('Няма такова нещо.', 'Nothing like that.') : tr('За да търсиш играчи, отвори League клиента.', 'Open the League client to search for players.')}</p>}
    </dialog>
  )
}
