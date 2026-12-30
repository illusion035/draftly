import fs from 'node:fs'

let file = ''
/** A small local diary of what automation did and why. No names, never sent anywhere. */
export function openLog(path: string): void {
  file = path
  try { if (fs.statSync(path).size > 200_000) fs.rmSync(path) } catch { /* first start */ }
}
export function note(text: string): void {
  if (!file) return
  try { fs.appendFileSync(file, `${new Date().toISOString()} ${text}\n`) } catch { /* the diary is optional */ }
}
