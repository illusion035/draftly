import { useId } from 'react'
import { tr } from '../../../shared/i18n'
import type { RankInfo } from '../../../shared/types'

/** Two ends of each tier's gradient; the app takes its accent from the player's own tier. */
const TIER: Record<string, [string, string]> = {
  IRON: ['#b7aea8', '#776d68'], BRONZE: ['#f0b58c', '#b5694a'], SILVER: ['#dfe8f2', '#8fa3b8'], GOLD: ['#ffe08a', '#e79b3c'],
  PLATINUM: ['#8ff5df', '#33a9c4'], EMERALD: ['#8df7b0', '#1fae78'], DIAMOND: ['#b3c7ff', '#7a6bf2'],
  MASTER: ['#f3b0ff', '#a24be0'], GRANDMASTER: ['#ffb0a3', '#e0445a'], CHALLENGER: ['#fff0b8', '#5fc3f0']
}
export const tierColors = (tier?: string): [string, string] => TIER[tier ?? ''] ?? ['#d3dcff', '#8d9bf0']

/** Division as a ring that fills up to 100 LP. */
export function RankRing({ rank, size }: { rank: RankInfo | null; size: number }) {
  const id = useId()
  const [a, b] = tierColors(rank?.tier)
  const apex = !!rank && !rank.division
  const share = !rank ? 0 : apex ? 1 : Math.min(1, rank.lp / 100)
  const R = 44, C = 2 * Math.PI * R
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" role="img" aria-label={rank ? `${rank.lp} LP` : tr('Без ранк', 'Unranked')}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient></defs>
        <circle cx="50" cy="50" r={R} className="ring-track" />
        {share > 0 && <circle cx="50" cy="50" r={R} stroke={`url(#${id})`} strokeDasharray={`${share * C} ${C}`} className="ring-fill" transform="rotate(-90 50 50)" />}
      </svg>
      <b className="disp" aria-hidden="true">{rank ? rank.division || rank.tier[0] : '–'}</b>
    </span>
  )
}
