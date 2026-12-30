import { tr } from '../shared/i18n'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import WebSocket from 'ws'

interface Credentials { port: number; password: string; secure: boolean }

export class LcuError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const RETRY_MS = 3000
const EVENTS = {
  phase: '/lol-gameflow/v1/gameflow-phase',
  readyCheck: '/lol-matchmaking/v1/ready-check',
  champSelect: '/lol-champ-select/v1/session',
  lobby: '/lol-lobby/v2/lobby',
  search: '/lol-matchmaking/v1/search'
} as const
export type LcuEvent = keyof typeof EVENTS

async function lockfileCandidates(): Promise<string[]> {
  if (process.env.DRAFTLY_LOCKFILE) return [process.env.DRAFTLY_LOCKFILE]
  const dirs = new Set<string>()
  try {
    const file = path.join(process.env.PROGRAMDATA ?? 'C:/ProgramData', 'Riot Games/RiotClientInstalls.json')
    const installs = JSON.parse(await fs.readFile(file, 'utf8'))
    for (const dir of Object.keys(installs.associated_client ?? {})) {
      if (/league of legends/i.test(dir)) dirs.add(path.normalize(dir))
    }
  } catch { /* fall back to the default folders */ }
  for (const drive of ['C', 'D', 'E']) dirs.add(path.normalize(`${drive}:/Riot Games/League of Legends/`))
  return [...dirs].map((d) => path.join(d, 'lockfile'))
}

async function readCredentials(): Promise<Credentials | null> {
  for (const file of await lockfileCandidates()) {
    try {
      const [, , port, password, protocol] = (await fs.readFile(file, 'utf8')).trim().split(':')
      if (port && password) return { port: Number(port), password, secure: protocol !== 'http' }
    } catch { /* client not running from this folder */ }
  }
  return null
}

/**
 * Connection to the League client's local API. The certificate is self-signed by Riot,
 * so verification is off, but only ever for 127.0.0.1.
 */
export class Lcu extends EventEmitter {
  private creds: Credentials | null = null
  private ws: WebSocket | null = null
  private timer: NodeJS.Timeout | null = null
  private stopped = false
  connected = false

  start(): void { void this.connect() }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.ws?.close()
  }

  private retry(): void {
    if (this.stopped) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.connect(), RETRY_MS)
  }

  private async connect(): Promise<void> {
    this.creds = await readCredentials()
    if (!this.creds) return this.retry()
    try {
      // The port opens before the user has logged in; wait until there is a summoner.
      await this.get('/lol-summoner/v1/current-summoner')
    } catch { return this.retry() }

    const { port, password, secure } = this.creds
    const ws = new WebSocket(`${secure ? 'wss' : 'ws'}://127.0.0.1:${port}/`, 'wamp', {
      rejectUnauthorized: false,
      headers: { Authorization: auth(password) }
    })
    this.ws = ws
    ws.on('open', () => {
      for (const uri of Object.values(EVENTS)) {
        ws.send(JSON.stringify([5, 'OnJsonApiEvent' + uri.replaceAll('/', '_')]))
      }
      this.connected = true
      this.emit('connected')
    })
    ws.on('message', (raw) => {
      const text = raw.toString()
      if (!text) return
      try {
        const [, , event] = JSON.parse(text)
        const name = (Object.keys(EVENTS) as LcuEvent[]).find((k) => EVENTS[k] === event?.uri)
        if (name) this.emit(name, event.eventType === 'Delete' ? null : event.data)
      } catch (e) { console.error('[lcu] bad event', e) }
    })
    ws.on('error', () => { /* close follows */ })
    ws.on('close', () => {
      if (this.connected) {
        this.connected = false
        this.emit('disconnected')
      }
      this.retry()
    })
  }

  get<T = any>(url: string, timeout?: number): Promise<T> { return this.request('GET', url, undefined, timeout) }

  request<T = any>(method: string, url: string, body?: unknown, timeout = 15000): Promise<T> {
    const creds = this.creds
    if (!creds) return Promise.reject(new LcuError(0, tr('League клиентът не е отворен', 'The League client is not open')))
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body)
      const options: https.RequestOptions = {
        host: '127.0.0.1', port: creds.port, path: url, method, rejectUnauthorized: false, timeout,
        headers: {
          Authorization: auth(creds.password), Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
        }
      }
      const req = (creds.secure ? https : http).request(options, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let data: any = null
          try { data = text ? JSON.parse(text) : null } catch { data = text }
          const status = res.statusCode ?? 0
          if (status >= 200 && status < 300) resolve(data)
          else reject(new LcuError(status, data?.message || tr(`League клиентът върна ${status}`, `The League client returned ${status}`)))
        })
      })
      req.on('timeout', () => req.destroy(new Error(tr('League клиентът не отговори', 'The League client did not respond'))))
      req.on('error', (e) => reject(new LcuError(0, e.message)))
      req.end(payload)
    })
  }
}

const auth = (password: string) => 'Basic ' + Buffer.from('riot:' + password).toString('base64')
