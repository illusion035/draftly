import { tr, LANGS, type Lang } from '../../../shared/i18n'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { useStore } from '../data'
import type { RunePage } from '../../../shared/types'

const CDN = 'https://ddragon.leagueoflegends.com/cdn'

export function Champ({ id, size = 40, dim }: { id: number; size?: number; dim?: boolean }) {
  const { champion, stat } = useStore()
  const c = champion(id)
  const style = { width: size, height: size }
  if (!c) return <span className="champ champ-empty" style={style} />
  return <img className={'champ' + (dim ? ' dim' : '')} style={style} src={`${CDN}/${stat.version}/img/champion/${c.key}.png`} alt={c.name} title={c.name} loading="lazy" />
}

export function Item({ id, size = 26 }: { id: number; size?: number }) {
  const { stat } = useStore()
  if (!id || !stat.items[id]) return <span className="item item-empty" style={{ width: size, height: size }} />
  return <img className="item" style={{ width: size, height: size }} src={`${CDN}/${stat.version}/img/item/${id}.png`} alt={stat.items[id]} title={stat.items[id]} loading="lazy" />
}

export function Spell({ id, size = 26 }: { id: number; size?: number }) {
  const { stat } = useStore()
  const s = stat.spells[id]
  return s ? <img className="item" style={{ width: size, height: size }} src={`${CDN}/${stat.version}/img/spell/${s.icon}.png`} alt={s.name} title={s.name} loading="lazy" /> : null
}

export function Rune({ id, size = 28 }: { id: number; size?: number }) {
  const { stat } = useStore()
  const r = stat.runes[id]
  return r ? <img className="rune" style={{ width: size, height: size }} src={r.icon} alt={r.name} title={r.name} loading="lazy" /> : null
}

export function RuneTree({ page }: { page: RunePage }) {
  const { stat } = useStore()
  const [key, ...rest] = page.perks
  return (
    <div className="runetree">
      <div className="rune-main">
        <Rune id={key} size={60} />
        <div>
          <strong className="disp">{stat.runes[key]?.name ?? tr('Руна', 'Rune')}</strong>
          <span className="muted">{stat.runes[page.primaryStyle]?.name} + {stat.runes[page.subStyle]?.name}</span>
        </div>
      </div>
      <div className="rune-rows">
        <div>{rest.slice(0, 3).map((id) => <Rune key={id} id={id} size={34} />)}</div>
        <div>{rest.slice(3, 5).map((id) => <Rune key={id} id={id} size={34} />)}</div>
        <div className="shards">{rest.slice(5).map((id, i) => <Rune key={i} id={id} size={22} />)}</div>
      </div>
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle" onClick={() => onChange(!checked)}>
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <i aria-hidden="true" />
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

const LANGUAGE: Record<Lang, string> = { bg: 'Български', en: 'English' }
export function LanguageSwitch() {
  const { app } = useStore()
  return (
    <div className="segmented lang" role="group" aria-label="Език / Language">
      {LANGS.map((l) => <button key={l} type="button" lang={l} title={LANGUAGE[l]} aria-label={LANGUAGE[l]} aria-pressed={app.settings.language === l} onClick={() => void window.draftly.setSettings({ language: l })}>{LANGUAGE[l]}</button>)}
    </div>
  )
}

export function Panel({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={'panel ' + className}>
      {(title || aside) && <header><h2>{title}</h2>{aside}</header>}
      {children}
    </section>
  )
}

export const Stat = ({ value, label, tone }: { value: string; label: string; tone?: string }) => <div className="stat"><strong className={`disp ${tone ?? ''}`}>{value}</strong><span>{label}</span></div>

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}</div>
}

/** Diverging bar: right/blue is good for the player, left/red is bad. `value` runs from -1 to 1. */
export function Edge({ value }: { value: number }) {
  const v = Math.max(-1, Math.min(1, value))
  return (
    <span className="edge" aria-hidden="true">
      <i className={v >= 0 ? 'pos' : 'neg'} style={{ width: `${Math.abs(v) * 50}%`, [v >= 0 ? 'left' : 'right']: '50%' }} />
    </span>
  )
}

export function ChampionPicker({ label, value, onChange }: { label: string; value: number | null; onChange: (id: number | null) => void }) {
  const { stat, champion } = useStore()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const list = useMemo(() => {
    const q = query.toLowerCase().replace(/[^a-z]/g, '')
    return stat.champions.filter((c) => !q || c.name.toLowerCase().replace(/[^a-z]/g, '').includes(q) || c.key.toLowerCase().includes(q)).slice(0, 60)
  }, [query, stat])
  const choose = (cid: number) => { onChange(cid); setQuery(''); setOpen(false); input.current?.blur() }

  return (
    <div className="picker">
      <label htmlFor={id}>{label}</label>
      <div className="picker-field">
        {value && !open ? <Champ id={value} size={30} /> : <Search size={18} aria-hidden="true" />}
        <input
          id={id} ref={input} role="combobox" aria-expanded={open} aria-controls={id + 'l'} aria-activedescendant={open && list[active] ? id + list[active].id : undefined}
          autoComplete="off" placeholder={value ? champion(value)?.name : tr('Търси шампион', 'Find a champion')} value={open ? query : value ? champion(value)?.name ?? '' : ''}
          onFocus={() => { setOpen(true); setActive(0) }} onBlur={() => { setOpen(false); setQuery('') }}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
            else if (e.key === 'Enter' && list[active]) choose(list[active].id)
            else if (e.key === 'Escape') input.current?.blur()
          }}
        />
        {value && !open && <button type="button" className="icon-btn" aria-label={tr(`Изчисти: ${label}`, `Clear: ${label}`)} onClick={() => onChange(null)}><X size={16} /></button>}
      </div>
      {open && (
        <ul id={id + 'l'} role="listbox" className="picker-list">
          {list.map((c, i) => (
            <li key={c.id} id={id + c.id} role="option" aria-selected={i === active} ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onMouseDown={(e) => { e.preventDefault(); choose(c.id) }}>
              <Champ id={c.id} size={26} />{c.name}
            </li>
          ))}
          {!list.length && <li className="muted">{tr('Няма такъв шампион', 'No such champion')}</li>}
        </ul>
      )}
    </div>
  )
}
