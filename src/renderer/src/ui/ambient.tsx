import { useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from '../data'

/* The light of the whole app comes from one champion: the picked one, the played one, or the one on screen. */
let current = 0
const listeners = new Set<() => void>()
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb) } }

export function useAmbient(championId: number | null | undefined): void {
  useEffect(() => {
    if (!championId || championId === current) return
    current = championId
    listeners.forEach((cb) => cb())
  }, [championId])
}

export const splash = (key: string) => `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${key}_0.jpg`

/** Blurred once as a still picture, so nothing is redrawn while a game is running. */
export function Backdrop() {
  const { champion } = useStore()
  const id = useSyncExternalStore(subscribe, () => current)
  const [shown, setShown] = useState<number[]>([])
  useEffect(() => {
    if (!id) return
    setShown((l) => [...l.filter((x) => x !== id).slice(-1), id])
    const t = setTimeout(() => setShown((l) => l.slice(-1)), 1200)
    return () => clearTimeout(t)
  }, [id])
  return <div className="backdrop" aria-hidden="true">{shown.map((x) => { const c = champion(x); return c && <img key={x} src={splash(c.key)} alt="" /> })}</div>
}

/** Sharp art behind the head of a page. */
export function Art({ id }: { id: number }) {
  const { champion } = useStore()
  const c = champion(id)
  return c ? <img key={c.key} className="art" src={splash(c.key)} alt="" /> : null
}
