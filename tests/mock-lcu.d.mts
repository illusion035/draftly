export interface Mock { state: any; set(key: 'phase' | 'readyCheck' | 'session' | 'lobby' | 'search', value: any): void; stop(): void }
export function startMock(lockfile: string, o?: { fallback?: (url: string) => Promise<{ s: number; j: any }> }): Promise<Mock>
export function makeSession(o?: { position?: string; picks?: Record<number, [number, boolean]>; bans?: number[]; bench?: boolean }): any
