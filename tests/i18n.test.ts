import fs from 'node:fs'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { lobbyProblem } from '../src/main/play'
import { SettingsStore } from '../src/main/settings'
import { matchTips } from '../src/shared/analysis'
import { setLang, tr } from '../src/shared/i18n'
import { smurfReport } from '../src/shared/smurf'

afterEach(() => setLang('bg'))
const player = (pid: number, team: number, x = {}) => ({ pid, team, role: 'mid', deaths: 11, kills: 1, assists: 1, earlyDeaths: 4, cs: 90, damage: 4000, damageShare: 0.1, kp: 0.2, vision: 5, controlWards: 0, soloKills: 0, objectiveDamage: 0, at10: null, at14: null, ...x })
const match: any = { duration: 1800, me: 1, win: false, remake: false, goldDiff: [0, 4000, -100], lanes: [], players: [player(1, 100), player(2, 200, { cs: 200, damage: 20000, vision: 30 })] }

test('the same match is explained in the chosen language', () => {
  const bg = matchTips(match)
  setLang('en')
  const en = matchTips(match)
  expect(en.length).toBe(bg.length)
  expect(en.length).toBeGreaterThan(5)
  expect(JSON.stringify(en)).not.toMatch(/[А-Яа-я]/)
  expect(bg.every((t) => /[А-Яа-я]/.test(t.title + t.detail))).toBe(true)
  const smurf = smurfReport({ level: 31, rank: null, games: Array.from({ length: 10 }, () => ({ championId: 1, win: true, kills: 20, deaths: 1, assists: 3 })) })
  expect(JSON.stringify(smurf)).not.toMatch(/[А-Яа-я]/)
  expect(lobbyProblem({ restrictions: [{ restrictionCode: 'PlayerDodgeRestriction' }] })).toContain('penalty')
})

test('the language is saved and applied on the next start; anything unknown means Bulgarian', () => {
  const file = path.join(fs.mkdtempSync(path.join(process.env.TEMP ?? '/tmp', 'draftly-')), 's.json')
  const s = new SettingsStore(file)
  expect(s.value.language).toBe('bg')
  s.update({ language: 'en' })
  setLang('bg')
  expect(new SettingsStore(file).value.language).toBe('en')
  expect(tr('да', 'yes')).toBe('yes')
  s.update({ language: 'xx' as any })
  expect(s.value.language).toBe('bg')
})

test('the English side of every pair is English', () => {
  const files = (fs.readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
  for (const f of files) {
    const text = fs.readFileSync(path.join('src', f), 'utf8')
    for (const [, en] of text.matchAll(/tr\('(?:[^'\\]|\\.)*', '((?:[^'\\]|\\.)*)'\)/g)) expect(en, f).not.toMatch(/[А-Яа-я]/)
  }
})
