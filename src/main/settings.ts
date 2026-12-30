import { setLang } from '../shared/i18n'
import fs from 'node:fs'
import path from 'node:path'
import { ROLES, type Position, type Settings } from '../shared/types'

const DEFAULTS: Settings = { autoAccept: false, acceptDelaySec: 2, autoRunes: true, autoItems: true, autoSpells: true, flashSlot: 'left', focusOnDraft: true, notifications: true, stopAfter: 2, queueId: 420, positions: null, language: 'bg' }

export class SettingsStore {
  value: Settings
  constructor(private file: string) {
    let saved: Partial<Settings> = {}
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* first start */ }
    this.value = clean({ ...DEFAULTS, ...saved })
    setLang(this.value.language)
  }
  update(patch: Partial<Settings>): void {
    this.value = clean({ ...this.value, ...patch })
    setLang(this.value.language)
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(this.value, null, 2))
  }
}

const isPosition = (p: unknown): p is Position => p === 'fill' || ROLES.includes(p as any)

const clean = (s: Settings): Settings => ({
  autoAccept: !!s.autoAccept, autoRunes: !!s.autoRunes, autoItems: !!s.autoItems, autoSpells: !!s.autoSpells, flashSlot: s.flashSlot === 'right' ? 'right' : 'left', focusOnDraft: !!s.focusOnDraft, notifications: !!s.notifications,
  language: s.language === 'en' ? 'en' : 'bg',
  stopAfter: [0, 2, 3].includes(Number(s.stopAfter)) ? Number(s.stopAfter) : DEFAULTS.stopAfter,
  queueId: Number(s.queueId) || DEFAULTS.queueId,
  positions: Array.isArray(s.positions) && s.positions.length === 2 && s.positions.every(isPosition) ? s.positions : null,
  acceptDelaySec: Math.max(0, Math.min(8, Math.round(Number(s.acceptDelaySec) || 0)))
})
