import { tr } from '../../../shared/i18n'
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useStore } from '../data'
import { LanguageSwitch, Panel, Segmented, Spell, Toggle } from '../ui/parts'
import { FLASH } from '../../../shared/spells'
import type { Settings } from '../../../shared/types'

/** The only place for everything the app does by itself; opens over any screen. */
export function SettingsSheet({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const { app, stat } = useStore()
  const s = app.settings
  const set = (patch: Partial<Settings>) => void window.draftly.setSettings(patch)
  return (
    <dialog ref={dialog} className="sheet" aria-label={tr('Настройки', 'Settings')} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
    <div className="sheet-body">
      <header><h2 className="disp">{tr('Настройки', 'Settings')}</h2><LanguageSwitch /><button type="button" className="icon-btn" aria-label={tr('Затвори', 'Close')} onClick={close}><X size={19} /></button></header>
      <Panel title={tr('Приемане на мачове', 'Accepting matches')}>
        <Toggle label={tr('Приемай мачовете вместо мен', 'Accept matches for me')} hint={tr('Ако откажеш в клиента или натиснеш „Не приемай“, програмата не се намесва.', 'If you decline in the client or press “Don\'t accept”, the app stays out of it.')} checked={s.autoAccept} onChange={(autoAccept) => set({ autoAccept })} />
        <label className="slider">
          <span><b>{tr('Изчакване преди приемане', 'Wait before accepting')}</b><small>{tr('Време да откажеш, ако не си готов.', 'Time to decline if you are not ready.')}</small></span>
          <input type="range" min={0} max={8} value={s.acceptDelaySec} disabled={!s.autoAccept} onChange={(e) => set({ acceptDelaySec: Number(e.target.value) })} />
          <output>{s.acceptDelaySec} {tr('сек.', 's')}</output>
        </label>
      </Panel>
      <Panel title="Champion select">
        <Toggle label={tr('Слагай руните автоматично', 'Set runes automatically')} hint={tr('Щом заключиш шампион. Ползва само своя страница „Draftly“, твоите не се пипат.', 'Once you lock a champion. Uses only its own “Draftly” page, yours are never touched.')} checked={s.autoRunes} onChange={(autoRunes) => set({ autoRunes })} />
        <Toggle label={tr('Слагай спеловете автоматично', 'Set summoner spells automatically')} hint={tr('Щом заключиш шампион. Ако после ги смениш в клиента, твоят избор остава.', 'Once you lock a champion. If you change them in the client afterwards, your choice stays.')} checked={s.autoSpells} onChange={(autoSpells) => set({ autoSpells })} />
        <div className="setting">
          <Spell id={FLASH} size={34} />
          <span><b>{tr('Място на Flash', 'Flash position')}</b><small>{tr('Другият спел отива на другия клавиш.', 'The other spell goes on the other key.')}</small></span>
          <Segmented label={tr('Място на Flash', 'Flash position')} value={s.flashSlot} onChange={(flashSlot) => set({ flashSlot })}
            options={[{ value: 'left', label: tr('Вляво (D)', 'Left (D)') }, { value: 'right', label: tr('Вдясно (F)', 'Right (F)') }]} />
        </div>
        <Toggle label={tr('Слагай предмети в магазина на играта', 'Put items into the in-game shop')} hint={tr('Готов сет за героя ти срещу опонента на лейна. Сменя само сета „Draftly“, твоите остават.', 'A ready set for your champion against your lane opponent. Replaces only the “Draftly” set, yours stay.')} checked={s.autoItems} onChange={(autoItems) => set({ autoItems })} />
        <Toggle label={tr('Покажи прозореца при начало на драфт', 'Show the window when a draft starts')} checked={s.focusOnDraft} onChange={(focusOnDraft) => set({ focusOnDraft })} />
      </Panel>
      <Panel title={tr('Пази LP-то си', 'Protect your LP')}>
        <div className="setting">
          <span><b>{tr('Предложи почивка след поредни загуби', 'Suggest a break after losses in a row')}</b><small>{tr('Само предупреждава. Винаги можеш да търсиш мач.', 'Only a warning. You can always queue.')}</small></span>
          <Segmented label={tr('Загуби', 'Losses')} value={String(s.stopAfter)} onChange={(v) => set({ stopAfter: Number(v) })} options={[{ value: '2', label: '2' }, { value: '3', label: '3' }, { value: '0', label: tr('Никога', 'Never') }]} />
        </div>
      </Panel>
      <Panel title={tr('Известия', 'Notifications')}>
        <Toggle label={tr('Известявай ме в Windows', 'Notify me in Windows')} hint={tr('При намерен мач и когато анализът след игра е готов. Само ако прозорецът не е отпред.', 'When a match is found and when the analysis after a game is ready. Only if the window is not in front.')} checked={s.notifications} onChange={(notifications) => set({ notifications })} />
      </Panel>
      <p className="fine">
        Draftly {app.version}. {tr('Статистики: OP.GG, пач', 'Stats: OP.GG, patch')} {stat.version.split('.').slice(0, 2).join('.')}. {tr('Твоите мачове се четат от League клиента и се пазят само на този компютър.', 'Your matches are read from the League client and kept only on this computer.')}
        {' '}{tr('Draftly не е одобрен от Riot Games и не изразява тяхното мнение. League of Legends е търговска марка на Riot Games, Inc.', 'Draftly isn\'t endorsed by Riot Games and doesn\'t reflect their views. League of Legends is a trademark of Riot Games, Inc.')}
      </p>
    </div>
    </dialog>
  )
}
