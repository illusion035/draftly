import { tr } from '../shared/i18n'
import type { SpellPair } from '../shared/spells'
import type { Lcu } from './lcu'

const URL = '/lol-champ-select/v1/session/my-selection'
/** Summoner's Rift and Howling Abyss; other modes have their own spells */
const MAPS = [11, 12]

export async function mapHasSpells(lcu: Lcu): Promise<boolean> {
  const id = await lcu.get('/lol-gameflow/v1/session').then((s) => s?.map?.id, () => 0)
  return !id || MAPS.includes(id)
}

/** Sets both spells in the running champion select and checks that the client took them. */
export async function applySpellPair(lcu: Lcu, [spell1Id, spell2Id]: SpellPair): Promise<void> {
  const done = async () => { const s = await lcu.get(URL); return s?.spell1Id === spell1Id && s?.spell2Id === spell2Id }
  if (await done()) return
  await lcu.request('PATCH', URL, { spell1Id, spell2Id })
  for (let i = 0; i < 6; i++) {
    if (await done()) return
    await new Promise((r) => setTimeout(r, 120))
  }
  throw new Error(tr('Клиентът не прие спеловете. Смени ги на ръка.', 'The client did not take the spells. Change them by hand.'))
}
