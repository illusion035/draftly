// Builds the current version into its own folder and points the desktop icon at it.
// A running older version keeps working; its folder goes away on a later release.
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const out = path.resolve('dist', `v${version}`)
const exe = path.join(out, 'win-unpacked', 'Draftly.exe')
if (fs.existsSync(exe)) throw new Error(`Version ${version} is already built. Raise "version" in package.json.`)

execSync('npx electron-vite build', { stdio: 'inherit' })
execSync(`npx electron-builder --win dir -c.directories.output="${out}"`, { stdio: 'inherit' })
if (!fs.existsSync(exe)) throw new Error('The build produced no Draftly.exe')

const script = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Draftly.lnk'));
$s.TargetPath=$env:DRAFTLY_EXE;$s.WorkingDirectory=(Split-Path $env:DRAFTLY_EXE);$s.IconLocation="$env:DRAFTLY_EXE,0";$s.Description='Draftly';$s.Save()`
execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, DRAFTLY_EXE: exe }, stdio: 'inherit' })
console.log(`Desktop icon -> ${exe}`)

for (const name of fs.readdirSync('dist')) {
  if ((!/^v\d/.test(name) && name !== 'win-unpacked') || name === `v${version}`) continue
  const dir = path.resolve('dist', name)
  // Renaming fails while the app runs from there, so nothing is removed under a running copy.
  try { fs.renameSync(dir, dir + '.old'); fs.rmSync(dir + '.old', { recursive: true, force: true }); console.log(`removed ${name}`) } catch { console.log(`kept ${name}: in use`) }
}
