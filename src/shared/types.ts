import type { CounterRow } from './draft-logic'
import type { Lang } from './i18n'
import type { FlashSlot, SpellPair } from './spells'
import type { TeamCompare } from './team'

export type Role = 'top' | 'jungle' | 'mid' | 'adc' | 'support'
export const ROLES: Role[] = ['top', 'jungle', 'mid', 'adc', 'support']

export interface Settings {
  autoAccept: boolean
  acceptDelaySec: number
  autoRunes: boolean
  autoItems: boolean
  autoSpells: boolean
  flashSlot: FlashSlot
  focusOnDraft: boolean
  notifications: boolean
  /** losses in a row after which the app suggests a break; 0 = never */
  stopAfter: number
  queueId: number
  /** null until chosen here; then the client's own preferences are used */
  positions: [Position, Position] | null
  language: Lang
}

export type Position = Role | 'fill'

/* ---------- live status ---------- */
export interface PlayState {
  /** queue of the open lobby, 0 when there is none */
  queueId: number
  isLeader: boolean
  members: number
  positions: [Position, Position] | null
  search: { startedAt: number; estimatedSec: number } | null
  penaltyUntil: number | null
}

export interface LivePlayer {
  /** empty when unknown or when the player hides their name */
  puuid: string
  championId: number
  ally: boolean
  isMe: boolean
  role: Role | null
  level: number
  kills: number
  deaths: number
  assists: number
  cs: number
  items: number[]
  respawnAt: number | null
}
export interface LiveEvent { at: number; ally: boolean; kind: 'kill' | 'tower' | 'dragon' | 'baron' | 'herald' | 'inhibitor'; killer: number; victim: number }
export interface LiveGame { startedAt: number; players: LivePlayer[]; events: LiveEvent[] }

export interface LpPoint { at: number; tier: string; division: string; lp: number }

export interface RankInfo { queue: string; tier: string; division: string; lp: number; wins: number; losses: number }
export interface Mastery { championId: number; points: number; level: number }

export interface Profile {
  puuid: string
  gameName: string
  tagLine: string
  level: number
  iconId: number
  region: string
  solo: RankInfo | null
  flex: RankInfo | null
  masteries: Mastery[]
}

/* ---------- static game data ---------- */
export interface Champion { id: number; key: string; name: string }
export interface RuneInfo { id: number; name: string; icon: string }
export interface StaticData {
  version: string
  champions: Champion[]
  runes: Record<number, RuneInfo>
  items: Record<number, string>
  /** completed items, without boots */
  finished: number[]
  /** every pair of real boots, upgraded ones included */
  boots: number[]
  /** full price in gold */
  prices: Record<number, number>
  /** items that turn into another one while owned: new id -> bought id */
  evolved: Record<number, number>
  spells: Record<number, { name: string; icon: string }>
}

/* ---------- match analysis ---------- */
export interface Snapshot { minute: number; gold: number; xp: number; cs: number }

export interface Player {
  pid: number
  team: 100 | 200
  puuid: string
  name: string
  tag: string
  championId: number
  role: Role | null
  win: boolean
  level: number
  kills: number
  deaths: number
  assists: number
  cs: number
  gold: number
  damage: number
  damageTaken: number
  objectiveDamage: number
  vision: number
  controlWards: number
  wardsPlaced: number
  wardsKilled: number
  items: number[]
  spells: [number, number]
  keystone: number
  subStyle: number
  kp: number
  damageShare: number
  earlyDeaths: number
  soloKills: number
  at10: Snapshot | null
  at14: Snapshot | null
  score: number
  /** Best of the winners and of the losers. 'ACE' is shown as SVP; saved matches keep the old name. */
  badge: 'MVP' | 'ACE' | null
}

/** 0 = even, 1 = ahead, 2 = gap, 3 = stomp */
export type GapLevel = 0 | 1 | 2 | 3
export interface LaneResult {
  role: Role
  blue: number
  red: number
  minute: number
  /** all diffs are blue minus red */
  goldDiff: number
  xpDiff: number
  csDiff: number
  points: number
  winner: 100 | 200 | null
  level: GapLevel
}

/** `fix` says what to do about a minus */
export interface Tip { kind: 'good' | 'bad'; title: string; detail: string; fix?: string }

/** `x` and `y` go from 0 to 1 with the own base at 0,0; `by` are enemy pids, the killer first */
export interface Death { at: number; x: number; y: number; by: number[]; lost: 'dragon' | 'baron' | 'herald' | 'grubs' | 'atakhan' | null }
export interface MatchDeaths { me: Death[]; rival: Death[] | null }

export interface MatchAnalysis {
  gameId: number
  queueId: number
  mapId: number
  createdAt: number
  duration: number
  remake: boolean
  win: boolean
  me: number
  players: Player[]
  lanes: LaneResult[]
  /** blue minus red team gold, one entry per minute */
  goldDiff: number[]
  /** null when the client has no timeline; missing in games saved by older versions until they are filled in */
  deaths?: MatchDeaths | null
}

export interface MatchesState { items: MatchAnalysis[]; loading: boolean; error: string | null; exhausted: boolean }

/* ---------- other players ---------- */
export interface PlayerFacts {
  level: number
  rank: RankInfo | null
  /** recent Summoner's Rift games, newest first; null while loading */
  games: { championId: number; win: boolean; kills: number; deaths: number; assists: number }[] | null
}
export type ScoutState = Record<string, PlayerFacts>

export interface WinLoss { wins: number; losses: number }
/** ranked games of the current season; null when unknown */
export interface SeasonRecord { solo: WinLoss | null; flex: WinLoss | null }

export interface PlayerRank extends RankInfo {
  /** the client returns 0 losses for everyone but the user, so `losses` must not be shown here */
  peak: { tier: string; division: string } | null
  lastSeason: { tier: string; division: string } | null
}
export interface PlayerProfile {
  puuid: string
  gameName: string
  tagLine: string
  level: number
  iconId: number
  /** the player made the profile private in the client */
  hidden: boolean
  solo: PlayerRank | null
  flex: PlayerRank | null
  masteries: Mastery[]
}
export interface PlayerGame {
  gameId: number
  queueId: number
  mapId: number
  createdAt: number
  duration: number
  remake: boolean
  championId: number
  role: Role | null
  win: boolean
  level: number
  kills: number
  deaths: number
  assists: number
  cs: number
  damage: number
  vision: number
  items: number[]
  spells: [number, number]
  keystone: number
  subStyle: number
}

/* ---------- draft ---------- */
export interface RunePage {
  primaryStyle: number
  subStyle: number
  /** 4 primary + 2 secondary + 3 shards */
  perks: number[]
  games: number
  winRate: number
}

export interface BuildSet { ids: number[]; games: number; winRate: number }

export interface Build {
  championId: number
  role: Role | null
  opponentId: number | null
  /** matchup: runes come from games versus this opponent; general: all games; client: Riot's own preset */
  source: 'matchup' | 'general' | 'client'
  runes: RunePage[]
  spells: BuildSet | null
  starter: BuildSet | null
  boots: BuildSet | null
  core: BuildSet | null
  /** worth buying, most played first */
  bootOptions: number[]
  /** finished items after the core */
  later: number[]
  /** true when `later` comes from games against this opponent */
  laterVersus: boolean
  skillOrder: string[]
  tip: string | null
  matchup: { games: number; winRate: number } | null
}

export interface Suggestion {
  championId: number
  score: number
  metaWinRate: number | null
  matchup: { games: number; winRate: number } | null
  mine: { games: number; wins: number; points: number }
  isMine: boolean
}

export interface BanSuggestion { championId: number; lossRate: number; games: number }

export interface DraftSlot { cellId: number; championId: number; locked: boolean; role: Role | null; isMe: boolean }

export interface DraftState {
  phase: string
  aram: boolean
  role: Role | null
  allies: DraftSlot[]
  enemies: DraftSlot[]
  bans: number[]
  myChampionId: number
  locked: boolean
  /** what the player has to do right now */
  turn: 'ban' | 'pick' | null
  endsAt: number | null
  /** my pick is still open, so a champion can be shown to the team */
  canPick: boolean
  /** champion shown for my ban */
  banChampionId: number
  /** ARAM: champions free to swap to */
  bench: number[]
  /** the two line-ups so far */
  teams: TeamCompare | null
  opponentId: number | null
  opponentManual: boolean
  suggestions: Suggestion[]
  banSuggestions: BanSuggestion[]
  build: Build | null
  loading: boolean
  error: string | null
}

export interface RuneStatus { state: 'idle' | 'applying' | 'applied' | 'error'; perks: number[]; message: string }

export interface ItemStatus { state: 'idle' | 'applying' | 'applied' | 'error'; key: string; message: string }

export interface SpellStatus { state: 'idle' | 'applying' | 'applied' | 'error'; pair: SpellPair | null; message: string }

export interface ReadyCheck { acceptAt: number | null; state: 'pending' | 'accepted' | 'skipped' | 'manual' }

/** Players opened in the app and own notes per enemy champion. */
export interface BookPlayer { puuid: string; name: string; tag: string; iconId: number; at: number; pinned: boolean }
export interface Book { players: BookPlayer[]; notes: Record<number, string> }

export interface AppState {
  version: string
  connected: boolean
  profile: Profile | null
  phase: string
  readyCheck: ReadyCheck | null
  play: PlayState
  live: LiveGame | null
  lpHistory: LpPoint[]
  /** the game that ended while the app was running, once analysed */
  finishedGameId: number | null
  draft: DraftState | null
  runeStatus: RuneStatus
  itemStatus: ItemStatus
  spellStatus: SpellStatus
  /** build for the running game */
  gameBuild: Build | null
  /** line-ups of the running game */
  gameTeams: TeamCompare | null
  settings: Settings
  book: Book
}

export interface ExploreQuery { role: Role; championId: number | null; opponentId: number | null }
export interface ExploreResult { suggestions: Suggestion[]; build: Build | null }

export interface CounterInfo {
  championId: number
  role: Role | null
  roles: Role[]
  winRate: number | null
  /** results of this champion against others, from its side */
  hard: CounterRow[]
  easy: CounterRow[]
  curve: { from: number; rate: number }[]
}
export interface TeamPick { championId: number; role: Role | null }

export interface DraftlyApi {
  getState(): Promise<AppState>
  getStatic(): Promise<StaticData>
  getMatches(): Promise<MatchesState>
  loadMoreMatches(): Promise<void>
  scout(puuids: string[]): Promise<ScoutState>
  onScout(cb: (s: ScoutState) => void): () => void
  findPlayer(riotId: string): Promise<{ puuid: string } | { error: string }>
  player(puuid: string): Promise<PlayerProfile>
  /** newest first; can take about ten seconds the first time */
  playerGames(puuid: string): Promise<PlayerGame[]>
  /** wins and losses of the season; null when nobody knows them */
  playerSeason(puuid: string): Promise<SeasonRecord | null>
  playerMatch(gameId: number, puuid: string): Promise<MatchAnalysis>
  explore(q: ExploreQuery): Promise<ExploreResult>
  counters(championId: number, role: Role | null): Promise<CounterInfo>
  compare(allies: TeamPick[], enemies: TeamPick[]): Promise<TeamCompare>
  /** resolves to an error message, or null when the client did it */
  chooseChampion(championId: number, kind: 'pick' | 'ban', lock: boolean): Promise<string | null>
  applyRunes(build: Build, index: number): Promise<RuneStatus>
  applyItems(build: Build): Promise<void>
  applySpells(build: Build): Promise<void>
  setSettings(patch: Partial<Settings>): Promise<void>
  setNote(championId: number, text: string): Promise<void>
  pinPlayer(puuid: string, pinned: boolean): Promise<void>
  setOpponent(championId: number | null): Promise<void>
  skipAccept(): Promise<void>
  acceptNow(): Promise<void>
  /** both resolve to an error message, or null when it worked */
  startQueue(queueId: number, positions: [Position, Position]): Promise<string | null>
  stopQueue(): Promise<string | null>
  reconnect(): Promise<string | null>
  onState(cb: (s: AppState) => void): () => void
  onMatches(cb: (s: MatchesState) => void): () => void
}
