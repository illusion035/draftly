import { tr } from '../shared/i18n'
import type { Lcu } from './lcu'

const URL = '/lol-champ-select/v1/session'
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** What this player can still do: the open pick, and the ban while it is their turn. */
export function myActions(s: any): { pick: any | null; ban: any | null } {
  const own: any[] = (s?.actions ?? []).flat().filter((a: any) => a.actorCellId === s.localPlayerCellId && !a.completed)
  return { pick: own.find((a) => a.type === 'pick') ?? null, ban: own.find((a) => a.type === 'ban' && a.isInProgress) ?? null }
}

/**
 * Shows or locks a champion in the client, the same way a click there would.
 * One request names the champion and locks it, so a champion shown earlier can never be locked by mistake.
 * The client also has `POST actions/{id}/complete`, but that answers 204 and does nothing.
 */
export async function chooseChampion(lcu: Lcu, championId: number, kind: 'pick' | 'ban', lock: boolean): Promise<void> {
  let s = await lcu.get(URL)
  if (kind === 'pick' && s.benchEnabled) {
    if (!(s.benchChampions ?? []).some((b: any) => b.championId === championId)) throw new Error(tr('Този герой вече не е на пейката.', 'This champion is no longer on the bench.'))
    await lcu.request('POST', `${URL}/bench/swap/${championId}`)
    return
  }
  const action = myActions(s)[kind]
  if (!action) throw new Error(kind === 'ban' ? tr('Сега не е твой ред да банваш.', 'It is not your turn to ban.') : tr('Вече си заключил герой.', 'You have already locked a champion.'))
  if (lock && !action.isInProgress) throw new Error(tr('Още не е твой ред. Героят е показан, заключи го на твоя ред.', 'It is not your turn yet. The champion is shown; lock it on your turn.'))

  const refused = () => new Error(tr('Клиентът не прие този герой. Може да е взет, баннат или да не го притежаваш.', 'The client refused this champion. It may be taken, banned or not owned.'))
  const find = () => (s.actions ?? []).flat().find((a: any) => a.id === action.id)
  const shown = () => {
    const me = (s.myTeam ?? []).find((p: any) => p.cellId === s.localPlayerCellId)
    return find()?.championId === championId || (kind === 'pick' && me?.championPickIntent === championId)
  }
  const settled = async (ok: () => boolean) => {
    for (let i = 0; i < 20; i++) {
      s = await lcu.get(URL)
      if (ok()) return true
      await pause(120)
    }
    return false
  }

  if (!lock && shown()) return
  await lcu.request('PATCH', `${URL}/actions/${action.id}`, { championId, completed: lock }).catch(() => { throw refused() })
  if (!(await settled(lock ? () => !!find()?.completed && find().championId === championId : shown))) throw refused()
}
