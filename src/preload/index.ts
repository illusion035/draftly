import { contextBridge, ipcRenderer } from 'electron'
import type { DraftlyApi } from '../shared/types'

const listen = (channel: string) => (cb: (payload: any) => void) => {
  const handler = (_e: unknown, payload: any) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.off(channel, handler) }
}

const api: DraftlyApi = {
  getState: () => ipcRenderer.invoke('state'),
  getStatic: () => ipcRenderer.invoke('static'),
  getMatches: () => ipcRenderer.invoke('matches'),
  loadMoreMatches: () => ipcRenderer.invoke('matches:more'),
  scout: (p) => ipcRenderer.invoke('scout', p),
  onScout: listen('scout'),
  findPlayer: (id) => ipcRenderer.invoke('player:find', id),
  player: (p) => ipcRenderer.invoke('player', p),
  playerSeason: (p) => ipcRenderer.invoke('player:season', p),
  playerGames: (p) => ipcRenderer.invoke('player:games', p),
  playerMatch: (id, p) => ipcRenderer.invoke('player:match', id, p),
  explore: (q) => ipcRenderer.invoke('explore', q),
  counters: (id, role) => ipcRenderer.invoke('counters', id, role),
  compare: (a, e) => ipcRenderer.invoke('compare', a, e),
  chooseChampion: (id, kind, lock) => ipcRenderer.invoke('choose', id, kind, lock),
  applyRunes: (b, i) => ipcRenderer.invoke('runes', b, i),
  applyItems: (b) => ipcRenderer.invoke('items', b),
  applySpells: (b) => ipcRenderer.invoke('spells', b),
  setSettings: (p) => ipcRenderer.invoke('settings', p),
  setNote: (id, text) => ipcRenderer.invoke('note', id, text),
  pinPlayer: (p, on) => ipcRenderer.invoke('player:pin', p, on),
  setOpponent: (id) => ipcRenderer.invoke('opponent', id),
  skipAccept: () => ipcRenderer.invoke('accept:skip'),
  acceptNow: () => ipcRenderer.invoke('accept:now'),
  startQueue: (id, positions) => ipcRenderer.invoke('queue:start', id, positions),
  stopQueue: () => ipcRenderer.invoke('queue:stop'),
  reconnect: () => ipcRenderer.invoke('game:reconnect'),
  onState: listen('state'),
  onMatches: listen('matches')
}
contextBridge.exposeInMainWorld('draftly', api)
