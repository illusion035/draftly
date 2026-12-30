import { tr } from '../../../shared/i18n'
import { useEffect, useState } from 'react'
import type { RankInfo, SeasonRecord, WinLoss } from '../../../shared/types'
import { num, rankName } from '../data'

/** undefined while loading, null when there is no answer. */
export function useSeason(puuid: string): SeasonRecord | null | undefined {
  const [found, setFound] = useState<{ puuid: string; record: SeasonRecord | null } | null>(null)
  useEffect(() => {
    if (!puuid) return
    let on = true
    window.draftly.playerSeason(puuid).then((record) => { if (on) setFound({ puuid, record }) }, () => { if (on) setFound({ puuid, record: null }) })
    return () => { on = false }
  }, [puuid])
  return !puuid ? null : found?.puuid === puuid ? found.record : undefined
}

export const rate = (r: WinLoss) => `${num((r.wins / (r.wins + r.losses)) * 100, 1)}%`
export const winsLosses = (r: WinLoss) => tr(`${num(r.wins)} победи, ${num(r.losses)} загуби`, `${num(r.wins)} wins, ${num(r.losses)} losses`)

/** One line for a row of players: rank and the win rate of the whole season. */
export function SeasonLine({ puuid, rank }: { puuid: string; rank: RankInfo | null | undefined }) {
  const s = useSeason(puuid)
  const r = s?.solo ?? s?.flex
  if (!r && !rank) return null
  return (
    <small className="season-line" title={r ? `${s?.solo ? 'Solo/Duo' : 'Flex'}: ${winsLosses(r)}` : undefined}>
      {rank && rankName(rank)}{rank && r && ' · '}{r && <><b>{rate(r)}</b> ({num(r.wins + r.losses)}){!s?.solo && ' Flex'}</>}
    </small>
  )
}
