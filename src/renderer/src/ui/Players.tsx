import { tr } from '../../../shared/i18n'
import { createContext, useContext } from 'react'

/** Opens a player's page. */
export const OpenPlayer = createContext<(puuid: string) => void>(() => {})

/** A player's name that leads to their page; plain text when the player hides or is a bot. */
export function PlayerName({ puuid, children, title }: { puuid: string; children: string; title?: string }) {
  const open = useContext(OpenPlayer)
  if (puuid.length < 20) return <b title={title}>{children}</b>
  return <button type="button" className="player-link" title={title ?? tr('Виж профила', 'View profile')} onClick={() => open(puuid)}>{children}</button>
}
