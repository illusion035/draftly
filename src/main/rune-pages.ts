import { tr } from '../shared/i18n'
import type { RunePage } from '../shared/types'
import type { Lcu } from './lcu'

const PREFIX = 'Draftly'

/**
 * Writes one rune page into the client and selects it. Only pages this app made
 * (name starts with "Draftly") are ever replaced; the player's own pages stay untouched.
 */
export async function applyRunePage(lcu: Lcu, page: RunePage, label: string): Promise<void> {
  const body = {
    name: `${PREFIX}: ${label}`.slice(0, 40),
    primaryStyleId: page.primaryStyle,
    subStyleId: page.subStyle,
    selectedPerkIds: page.perks,
    current: true
  }
  const pages = await lcu.get<any[]>('/lol-perks/v1/pages')
  const own = pages.find((p) => p.name?.startsWith(`${PREFIX}:`) && p.isDeletable)
  if (own) {
    await lcu.request('DELETE', `/lol-perks/v1/pages/${own.id}`)
  } else {
    const inventory = await lcu.get('/lol-perks/v1/inventory')
    if (!inventory.canAddCustomPage) {
      throw new Error(tr('Нямаш свободна страница за руни. Изтрий една в клиента и опитай пак.', 'You have no free rune page. Delete one in the client and try again.'))
    }
  }
  await lcu.request('POST', '/lol-perks/v1/pages', body)
  const current = await lcu.get('/lol-perks/v1/currentpage')
  if (!current?.name?.startsWith(`${PREFIX}:`)) throw new Error(tr('Клиентът не избра новата страница с руни.', 'The client did not select the new rune page.'))
}
