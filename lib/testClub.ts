// The test club, the only copy of its rules (D308–D317, Ross, 24 Nov 2026).
//
// Pints Golf Club is played by fictional characters alongside Ross and a few
// real friends, so a season can be watched end to end on the live site
// without waiting for real people to play it. A club is a test club only
// while `clubs.is_test` says so (migration 103, set by hand) — nothing here
// ever turns it on.
//
// This file decides; `app/admin/test-club/wipe.ts` does, on an injected
// store, and `/admin/test-club` is the page. Pure.

import { CARD_FORMS, type CardForm } from './testClubCards'
import { REACTIONS, type Reaction } from './feed'
import { noteIssue, readClubNote, type ClubEventType } from './clubEvents'

/** Pints, the one test club so far — named so the page can say what it is about. */
export const PINTS_SLUG = 'pints-golf-club'

/** Where a fictional account's address lives (D308): nothing is ever sent there. */
export const TEST_EMAIL_DOMAIN = 'greendot.invalid'

/** A fictional character's address, e.g. `jed.bartlet@pints.greendot.invalid`. */
export function testEmail(username: string, clubSlug: string): string {
  const club = clubSlug.split('-')[0] || 'test'
  return `${username}@${club}.${TEST_EMAIL_DOMAIN}`
}

/** Said while migration 103 is not in. */
export const TEST_CLUB_NOT_READY = 'The test club is not set up yet — paste migration 103 first.'

// ─── The keep-list (D311) ─────────────────────────────────────────

/** The usernames typed into the keep-list: one a line or comma, trimmed, lower case, no repeats. */
export function readKeepList(raw: string): string[] {
  const out: string[] = []
  for (const part of String(raw ?? '').split(/[\n,]+/)) {
    const u = part.trim().replace(/^@/, '').toLowerCase()
    if (u && !out.includes(u)) out.push(u)
  }
  return out
}

/** The most the keep-list holds — Ross and a few friends. */
export const MAX_KEEP = 12

// ─── The wipe (D311) ──────────────────────────────────────────────

/** One row of the club's list, as the wipe sees it. */
export interface WipeRow { id: string; userId: string | null; owner?: boolean }

/**
 * Which of the club's list rows go. Every row but a keep-list account's own
 * row and an owner's (a club keeps its owner, keep-list or not — Ross, 24
 * Nov 2026) — and never a keep-list account's row, even one taken off the list.
 * A fictional account in the keep-list is not kept: the characters are
 * always the wipe’s (D311 — a reseed makes them afresh).
 */
export function rowsToWipe(
  rows: readonly WipeRow[],
  keep: ReadonlySet<string>,
  fictional: ReadonlySet<string>,
): { wipe: string[]; kept: string[] } {
  const wipe: string[] = []
  const kept: string[] = []
  for (const r of rows) {
    if (r.userId && !fictional.has(r.userId) && (keep.has(r.userId) || r.owner)) kept.push(r.id)
    else wipe.push(r.id)
  }
  return { wipe, kept }
}

/** The club's own tables a wipe empties, child before parent (each `club_id`-keyed). */
export const CLUB_TABLES = [
  'club_tee_bookings', 'club_activity', 'club_awards', 'club_events',
  'club_presets', 'club_labels', 'club_locations', 'feed_reports',
  'test_week_loads',
] as const

/** The tables whose rows outside the club are counted before and after a wipe (D311's check). */
export const OUTSIDE_TABLES = [
  'trips', 'players', 'rounds', 'scores', 'trip_members', 'club_members',
  'club_events', 'club_tee_bookings', 'card_summaries', 'feed_items',
  'account_usernames',
] as const
export type OutsideTable = (typeof OUTSIDE_TABLES)[number]
export type Counts = Partial<Record<OutsideTable, number>>

/**
 * Whether nothing outside the club changed: every table's count the same
 * before and after. The site is live, so a real trip scoring meanwhile moves
 * a count — `changed` names each table so the page can say which.
 */
export function outsideUnchanged(before: Counts, after: Counts): { same: boolean; changed: OutsideTable[] } {
  const changed = OUTSIDE_TABLES.filter(t => before[t] !== undefined && after[t] !== undefined && before[t] !== after[t])
  return { same: changed.length === 0, changed }
}

/** What a wipe will take, counted, for the page to show before it asks. */
export interface WipePreview {
  club: { id: string; name: string; slug: string }
  events: number
  listRows: number
  keptRows: number
  fictionalAccounts: number
  clubRows: Partial<Record<(typeof CLUB_TABLES)[number] | 'club_categories' | 'feed_items', number>>
  keep: { userId: string; username: string | null; onList: boolean }[]
}

/** The words a wipe must be confirmed with: the club's name, exactly (case aside). */
export function wipeConfirmed(typed: string, clubName: string): boolean {
  return String(typed ?? '').trim().toLowerCase() === clubName.trim().toLowerCase()
}

// ─── Platform figures (D316) ──────────────────────────────────────

/**
 * Whether a trip counts in a platform-wide figure — the admin's counts,
 * anything sent to Golf Ireland. A test club's events never do. Handed the
 * set of test clubs' trip ids (`testTripIds` in app/admin/test-club/store.ts).
 */
export const countsOnPlatform = (tripId: string, testTrips: ReadonlySet<string>) => !testTrips.has(tripId)

// ─── The characters (D309) ────────────────────────────────────────

export type CommentRate = 'low' | 'mid' | 'high' | 'every card'
const COMMENT_RATES: readonly CommentRate[] = ['low', 'mid', 'high', 'every card']

/** One fictional member, as data/test-club/characters.json keeps them. */
export interface Character {
  key: string
  name: string
  username: string
  /** A handicap index; below zero is a plus handicap (-0.4 is +0.4). */
  handicap: number
  gender: 'M' | 'F'
  /** A membership's name, one of `MEMBERSHIPS`. */
  membership: string
  birthDate: string
  voice: string
  needles: string[]
  defersTo: string[]
  commentRate: CommentRate
  officer?: boolean
  clubhouse?: boolean
  /**
   * The forms their cards are drawn from, one picked by the seed each round
   * (Jed's is only ever wild) — so a 3.3 grinder plays like one and a player
   * losing his game keeps losing it. Left out, the club's usual spread.
   */
  forms?: CardForm[]
  /**
   * A real friend of Ross's, played by the seed like a character (D364, Ross,
   * 29 Nov 2026): a seeded account with the shared password, handed to them
   * to sign in with. Their lines roast their golf; nothing sexual about them.
   */
  friend?: boolean
}

/** The test club's memberships (D311): name, code, days played (0 Monday … 6 Sunday), junior. */
export const MEMBERSHIPS: readonly { name: string; code: string; days: number[]; junior: boolean }[] = [
  { name: 'Full', code: 'FULL', days: [0, 1, 2, 3, 4, 5, 6], junior: false },
  { name: 'Senior', code: 'SNR', days: [0, 1, 2, 3, 4, 5, 6], junior: false },
  { name: '6 Day', code: 'SIX', days: [0, 1, 2, 3, 4, 6], junior: false },
  { name: 'Junior', code: 'JNR', days: [0, 1, 2, 3, 4, 5, 6], junior: true },
]

/** Where a keep-list member with no membership is put by a reseed. */
export const DEFAULT_MEMBERSHIP = 'Full'

/** The test club's labels (D311): each as a label's groups, memberships named rather than by id. */
export const TEST_LABELS: readonly { name: string; colour: string; genders?: ('M' | 'F')[]; memberships?: string[]; maxIndex?: number }[] = [
  { name: 'Ladies', colour: '#C24D7C', genders: ['F'] },
  { name: 'Seniors', colour: '#4F6B7A', memberships: ['Senior'] },
  { name: 'Single figures', colour: '#22375E', maxIndex: 9.9 },
]

/** Why a character will not do, in a sentence — null when it will. */
export function characterIssue(c: Partial<Character>, deny: readonly string[]): string | null {
  const who = c.name || c.key || 'A character'
  if (!c.key || !/^[a-z0-9-]{1,40}$/.test(c.key)) return `${who}: a key is lower-case letters, numbers and dashes.`
  if (!c.name || !c.name.trim()) return `${who}: no name.`
  if (!c.username || !/^[a-z0-9._]{3,20}$/.test(c.username) || /^[.]|[.]$/.test(c.username)) return `${who}: the username is 3 to 20 letters, numbers, dots and underscores.`
  if (typeof c.handicap !== 'number' || c.handicap < -10 || c.handicap > 54) return `${who}: a handicap is +10 to 54.`
  if (c.gender !== 'M' && c.gender !== 'F') return `${who}: gender is M or F.`
  if (!MEMBERSHIPS.some(m => m.name === c.membership)) return `${who}: no membership called ${c.membership}.`
  if (!c.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(c.birthDate)) return `${who}: a date of birth is YYYY-MM-DD.`
  if (!COMMENT_RATES.includes(c.commentRate as CommentRate)) return `${who}: the comment rate is low, mid, high or every card.`
  if (c.forms !== undefined && (!Array.isArray(c.forms) || !c.forms.length || c.forms.some(f => !CARD_FORMS.includes(f)))) return `${who}: forms are a list of ${CARD_FORMS.join(', ')}.`
  const real = deniedName(c.name, deny)
  if (real) return `${who}: the name ${real} is a real person’s (deny-list.txt).`
  return null
}

/** A deny-list name found in `name`, whole words, case aside — null when none. */
export function deniedName(name: string, deny: readonly string[]): string | null {
  const n = ` ${name.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ')} `
  for (const d of deny) {
    const t = d.trim().toLowerCase().replace(/\s+/g, ' ')
    if (t && n.includes(` ${t} `)) return d.trim()
  }
  return null
}

/** The deny-list file read: one name a line, `#` comments and blank lines skipped. */
export function readDenyList(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
}

/** The characters file read and checked — the cast, or the first thing wrong. */
export function readCharacters(raw: unknown, deny: readonly string[]): { ok: true; cast: Character[] } | { ok: false; error: string } {
  const list = (raw && typeof raw === 'object' ? (raw as { characters?: unknown }).characters : null)
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: 'characters.json lists nobody.' }
  const cast: Character[] = []
  for (const c of list as Partial<Character>[]) {
    const issue = characterIssue(c, deny)
    if (issue) return { ok: false, error: issue }
    if (cast.some(x => x.key === c.key)) return { ok: false, error: `Two characters have the key ${c.key}.` }
    if (cast.some(x => x.username === c.username)) return { ok: false, error: `Two characters have the username ${c.username}.` }
    cast.push({ needles: [], defersTo: [], ...c } as Character)
  }
  for (const c of cast) {
    for (const k of c.defersTo) if (!cast.some(x => x.key === k)) return { ok: false, error: `${c.name} defers to ${k}, who is not a character.` }
  }
  return { ok: true, cast }
}

/** A character's number on the club's list: T01, T02… — never a real member's. */
export const memberNumber = (i: number) => `T${String(i + 1).padStart(2, '0')}`

// ─── Casual tee times for the coming week (D311) ──────────────────

/** A small, steady hash — the same characters book the same times every reseed. */
export function seedHash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/**
 * Who books a casual tee time on each of the next seven days, in twos and
 * threes, at a morning time — by the characters' keys, never a real member.
 * The times are wishes: the club's own sheet decides what exists (the seed
 * books the nearest open time and skips a day it cannot).
 */
export function casualPlan(cast: readonly Character[], from: string, days = 7): { day: string; time: string; who: string[] }[] {
  const out: { day: string; time: string; who: string[] }[] = []
  const start = Date.parse(`${from}T12:00:00Z`)
  for (let d = 1; d <= days; d++) {
    const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10)
    const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7
    const h = seedHash(day)
    const groups = 1 + (h % 2)
    const used = new Set<string>()
    for (let g = 0; g < groups; g++) {
      const size = 2 + ((h >>> (g + 3)) % 2)
      const who: string[] = []
      for (let i = 0; who.length < size && i < cast.length * 3; i++) {
        const c = cast[(seedHash(`${day}:${g}:${i}`)) % cast.length]
        if (used.has(c.key)) continue
        // A 6 Day member does not play on Saturday.
        if (!(MEMBERSHIPS.find(m => m.name === c.membership)?.days ?? []).includes(weekday)) continue
        used.add(c.key); who.push(c.key)
      }
      const minutes = 8 * 60 + 30 + ((h >>> (g * 4)) % 12) * 30
      if (who.length >= 2) out.push({ day, time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, who })
    }
  }
  return out
}

// ─── Playing a competition (D311, D312) ───────────────────────────


/**
 * One competition the test club plays — the reseed's history and, from
 * stage s2, a week file's. `key` names it for good (`test:<key>` on the
 * event), so playing it again finds it rather than making a second.
 */
export interface PlaySpec {
  key: string
  name: string
  /** The day, YYYY-MM-DD (Irish). */
  day: string
  scoring: 'stableford' | 'strokes'
  /** Who may enter: the ladies (women only), or one membership by name. */
  entry?: { genders?: ('M' | 'F')[]; membership?: string }
  /** Each player's form, by character key. */
  players: Record<string, CardForm>
  /** The tee times' groups, by character key, first tee first. */
  groups: string[][]
  set?: { who: string; hole: number; gross: number }[]
  certify: boolean
}

/** A list in a seeded order — the same every time for the same seed. */
export function seededOrder<T>(items: readonly T[], seed: string): T[] {
  return [...items].map((x, i) => ({ x, k: seedHash(`${seed}:${i}`) })).sort((a, b) => a.k - b.k).map(p => p.x)
}

/** Players into tee-time groups: fours, then threes so nobody plays alone. */
export function groupsOf(keys: readonly string[]): string[][] {
  const n = keys.length
  if (n <= 4) return n ? [[...keys]] : []
  // Five cannot be fours and threes: a three and a two.
  if (n === 5) return [keys.slice(0, 3), keys.slice(3)]
  const threes = (4 - (n % 4)) % 4
  const fours = (n - threes * 3) / 4
  const out: string[][] = []
  let i = 0
  for (let g = 0; g < fours; g++) { out.push(keys.slice(i, i + 4)); i += 4 }
  for (let g = 0; g < threes; g++) { out.push(keys.slice(i, i + 3)); i += 3 }
  return out
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const weekday = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7

/** Whether a character may play on a day by their membership (0 Monday … 6 Sunday). */
const playsOn = (c: Character, day: string) => (MEMBERSHIPS.find(m => m.name === c.membership)?.days ?? []).includes(weekday(day))

/** A form for a character on a day — from their own forms where they have them (Jed's is always wild, D312). */
export function formFor(c: Character, seed: string): CardForm {
  if (c.forms?.length) return c.forms[seedHash(`${seed}:${c.key}`) % c.forms.length]
  if (c.key === 'jed') return 'wild'
  const roll = seedHash(`${seed}:${c.key}`) % 20
  return roll < 2 ? 'hot' : roll < 6 ? 'good' : roll < 14 ? 'steady' : roll < 18 ? 'poor' : 'awful'
}

/**
 * The reseed's history (D311): eight competitions over the last eight weeks
 * before `today` — six Saturdays (Full and Senior members; a 6 Day member
 * cannot play a Saturday), a ladies' Tuesday and a seniors' Wednesday — all
 * certified, so Results and Golfer of the Year have a season behind them.
 * Jed's 4 on the 18th in the President's Prize is the set piece.
 */
export function seasonPlan(cast: readonly Character[], today: string): PlaySpec[] {
  const lastSat = addDays(today, -(((weekday(today) - 5) + 7) % 7 || 7))
  const saturdays = ['Autumn Medal', 'Saturday Stableford', 'President’s Prize', 'Captain’s Prize', 'November Medal', 'November Stableford']
  const out: PlaySpec[] = []
  saturdays.forEach((name, i) => {
    const day = addDays(lastSat, -7 * (saturdays.length - 1 - i))
    const key = `season-${String(i + 1).padStart(2, '0')}`
    const eligible = cast.filter(c => playsOn(c, day))
    // Most weeks most of the club plays; somebody always has a reason not to.
    const field = seededOrder(eligible, key).slice(0, Math.max(6, eligible.length - (seedHash(key) % 3)))
    out.push({
      key, name, day, scoring: name.includes('Medal') ? 'strokes' : 'stableford',
      players: Object.fromEntries(field.map(c => [c.key, formFor(c, key)])),
      groups: groupsOf(field.map(c => c.key)),
      ...(name === 'President’s Prize' && field.some(c => c.key === 'jed') ? { set: [{ who: 'jed', hole: 18, gross: 4 }] } : {}),
      certify: true,
    })
  })
  const ladies = cast.filter(c => c.gender === 'F')
  const ladiesDay = addDays(lastSat, -4 - 14)
  out.push({
    key: 'season-ladies', name: 'Ladies’ Stableford', day: ladiesDay, scoring: 'stableford', entry: { genders: ['F'] },
    players: Object.fromEntries(ladies.filter(c => playsOn(c, ladiesDay)).map(c => [c.key, formFor(c, 'season-ladies')])),
    groups: groupsOf(ladies.filter(c => playsOn(c, ladiesDay)).map(c => c.key)), certify: true,
  })
  const seniors = cast.filter(c => c.membership === 'Senior')
  const seniorsDay = addDays(lastSat, -3 - 28)
  out.push({
    key: 'season-seniors', name: 'Seniors’ Stableford', day: seniorsDay, scoring: 'stableford', entry: { membership: 'Senior' },
    players: Object.fromEntries(seniors.map(c => [c.key, formFor(c, 'season-seniors')])),
    groups: groupsOf(seniors.map(c => c.key)), certify: true,
  })
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

// ─── Statuses, comments and dots (D313) ───────────────────────────

/** A competition's banter: statuses by the card's own player, comments by anybody on a card in it. */
export interface Banter {
  statuses?: Record<string, string>
  comments?: { on: string; by: string; text: string }[]
}

/** The feed's own limits (lib/feed.ts STATUS_MAX, COMMENT_MAX) — repeated here only to check a file; the feed checks again. */
export const BANTER_STATUS_MAX = 140
export const BANTER_COMMENT_MAX = 280

/** Why a competition's banter will not do, in a sentence — null when it will. `players` are the keys who played it. */
export function banterIssue(b: Banter, cast: readonly Character[], players: readonly string[]): string | null {
  const known = new Set(cast.map(c => c.key))
  for (const [k, text] of Object.entries(b.statuses ?? {})) {
    if (!players.includes(k)) return `A status for ${k}, who did not play.`
    if (!text.trim() || [...text].length > BANTER_STATUS_MAX) return `${k}’s status is empty or over ${BANTER_STATUS_MAX} characters.`
  }
  for (const c of b.comments ?? []) {
    if (!players.includes(c.on)) return `A comment on ${c.on}’s card, who did not play.`
    if (!known.has(c.by)) return `A comment by ${c.by}, who is not a character.`
    if (!c.text.trim() || [...c.text].length > BANTER_COMMENT_MAX) return `${c.by}’s comment on ${c.on} is empty or over ${BANTER_COMMENT_MAX} characters.`
  }
  return null
}

/** How many of a competition's other cards each comment rate puts a dot on. */
const DOTS: Record<CommentRate, number> = { 'every card': 99, high: 3, mid: 1, low: 0 }

/** Who reacts to whose card in a competition, and with which of the six (D348), by the characters' comment rates — never their own, the same every time. */
export function dotPlan(cast: readonly Character[], players: readonly string[], seed: string): { by: string; on: string; emoji: Reaction }[] {
  const out: { by: string; on: string; emoji: Reaction }[] = []
  for (const c of cast) {
    const others = seededOrder(players.filter(p => p !== c.key), `${seed}:dot:${c.key}`)
    for (const on of others.slice(0, DOTS[c.commentRate])) out.push({ by: c.key, on, emoji: seededOrder([...REACTIONS], `${seed}:react:${c.key}:${on}`)[0] })
  }
  return out
}

// ─── The club match play, part-way through its draw (D311) ────────

/** How far each match of the reseeded match play has got. */
export type MatchStage = 'finalised' | 'live' | 'waiting'

/**
 * The reseeded match play (D311, s1c): made three weeks ago, entries closed
 * the Friday before last, the draw made then **by handicap** (so the best
 * players have byes), the first round played and decided, the quarter-finals
 * part-way — two decided, one in play, one not even arranged, and so a day
 * or two overdue. Every date comes off `today`, so a reseed always reads
 * as a match play in its fourth week.
 */
export interface MatchPlayPlan {
  key: string
  name: string
  /** When it is made (the clock it is made at). */
  madeOn: string
  /** Entries close: a day, 18:00. The draw is made then. */
  closesOn: string
  /** A play-by date a round, the Final last. */
  deadlines: string[]
  /** The day each round's matches were played, by round number — a later match plays a day after an earlier one. */
  playedOn: Record<number, string>
  /** What each real match has reached, by round number then the match's order among that round's real matches. */
  stages: Record<number, MatchStage[]>
  /** How many holes the match in play has been scored through. */
  liveHoles: number
}

const dayOffset = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export function matchPlayPlan(today: string): MatchPlayPlan {
  return {
    key: 'matchplay-1',
    name: 'Pints Matchplay',
    madeOn: dayOffset(today, -21),
    closesOn: dayOffset(today, -18),
    deadlines: [dayOffset(today, -9), dayOffset(today, -2), dayOffset(today, 12), dayOffset(today, 26)],
    playedOn: { 1: dayOffset(today, -12), 2: dayOffset(today, -4) },
    stages: {
      // Every first-round match, however many the field makes (fourteen entrants: two byes, six matches).
      1: Array<MatchStage>(8).fill('finalised'),
      2: ['finalised', 'finalised', 'live', 'waiting'],
    },
    liveHoles: 9,
  }
}

/** The stage of the nth real match of a round — anything beyond the plan is waiting. */
export const stageOf = (p: MatchPlayPlan, round: number, n: number): MatchStage => p.stages[round]?.[n] ?? 'waiting'

// ─── Week files (D312) ────────────────────────────────────────────

/** A casual tee time a week file books: the characters, by key, on a day at about a time. */
export interface WeekCasual { day: string; time: string; who: string[] }

/** One week of the club's play, as data/test-club/weeks/<Monday>.json holds it. */
export interface WeekFile {
  /** The Monday it starts on. */
  week: string
  title: string
  competitions: (PlaySpec & Banter)[]
  casual: WeekCasual[]
  /** Streams v2 (D333): characters who are friends — so friends.stream has something in it. */
  friends?: [string, string][]
  /** A notice from the club in club.stream, by an Officer or Clubhouse character (D325). */
  posts?: WeekPost[]
  /** Stream groups (D343): made by a character, with friends of theirs in them — in friends.stream's place. */
  groups?: WeekGroup[]
  /** A status on its own, posted in one of the week's groups, and the talk under it (D328, D343). */
  own?: WeekOwn[]
  /** Talk under a club match play's result, in comp.stream (D332) — found by its winner. */
  results?: WeekResult[]
  /** The club's own events on its calendar (D364), put there by the office character as the Clubhouse does. */
  events?: WeekEvent[]
}

/**
 * One of the club's own events (lib/clubEvents.ts): a dinner, the AGM, the
 * greens closed. Its day may run past the week — a dinner is announced weeks
 * ahead — up to `EVENT_AHEAD_DAYS` after its Monday.
 */
export interface WeekEvent {
  key: string; title: string; type: ClubEventType; day: string; endsOn?: string
  start?: string; end?: string; place?: string; notes?: string
  office?: boolean; blocksSheet?: boolean
}
export const EVENT_AHEAD_DAYS = 90

/** The Ref a week's event is kept under, so loading it again finds it. */
export const eventRef = (key: string) => `test:${key}`

/** A week's event as the Clubhouse's event panel hands it to the club route. */
export function eventDraft(e: WeekEvent) {
  return {
    ref: eventRef(e.key), title: e.title, type: e.type, startsOn: e.day, endsOn: e.endsOn ?? null,
    startTime: e.start ?? null, endTime: e.end ?? null, place: e.place ?? null, notes: e.notes ?? null,
    visibility: e.office ? 'office' : 'members', blocksSheet: !!e.blocksSheet,
  }
}

export interface WeekTalk { by: string; text: string }
export interface WeekPost { key: string; by: string; day: string; time?: string; title?: string; text: string; link?: string; comments?: WeekTalk[] }
export interface WeekOwn { key: string; by: string; day: string; time?: string; text: string; comments?: WeekTalk[]; /** The week's group it is posted in (D343). */ group: string }
/** A stream group (D343): `by` makes it and is its admin; `members` are friends of theirs. */
export interface WeekGroup { key: string; name: string; by: string; members: string[] }
/** `winner` names the result; left out, the club's latest result — so a line need not know who won. */
export interface WeekResult { key: string; winner?: string; comments: WeekTalk[] }

const WEEK_DAY = /^\d{4}-\d{2}-\d{2}$/
const KEY = /^[a-z0-9-]{3,40}$/
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const FORM_WORDS = ['hot', 'good', 'steady', 'poor', 'awful', 'wild']

/** The seven days a week covers, Monday first. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => dayOffset(monday, i))
}

/**
 * A week file read and checked whole — the week, or the first thing wrong.
 * **Only characters** (D314): a name that is not in characters.json — a real
 * friend's, above all — is refused, so nothing is ever booked, scored or
 * signed for a real member.
 */
export function readWeek(raw: unknown, cast: readonly Character[]): { ok: true; week: WeekFile } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const monday = String(r.week ?? '')
  if (!WEEK_DAY.test(monday) || new Date(`${monday}T12:00:00Z`).getUTCDay() !== 1) return { ok: false, error: 'A week file names its Monday as YYYY-MM-DD.' }
  const days = weekDays(monday)
  const known = new Set(cast.map(c => c.key))
  const notCharacter = (k: string) => (known.has(k) ? null : `${k} is not a character — a real member is never booked, scored or signed for (D314).`)
  const comps = Array.isArray(r.competitions) ? r.competitions as Record<string, unknown>[] : []
  const casual = Array.isArray(r.casual) ? r.casual as Record<string, unknown>[] : []
  if (comps.length > 12 || casual.length > 20) return { ok: false, error: 'A week holds at most 12 competitions and 20 casual times.' }
  const out: (PlaySpec & Banter)[] = []
  for (const c of comps) {
    const key = String(c.key ?? '')
    const label = key || 'A competition'
    if (!KEY.test(key)) return { ok: false, error: `${label}: a key is lower-case letters, numbers and dashes.` }
    if (out.some(x => x.key === key)) return { ok: false, error: `${key}: used twice.` }
    const name = String(c.name ?? '').trim()
    if (!name || name.length > 60) return { ok: false, error: `${key}: a name of 1 to 60 characters.` }
    const day = String(c.day ?? '')
    if (!days.includes(day)) return { ok: false, error: `${key}: its day, ${day || 'none'}, is not in the week of ${monday}.` }
    if (c.scoring !== 'stableford' && c.scoring !== 'strokes') return { ok: false, error: `${key}: scoring is stableford or strokes.` }
    const entry = (c.entry && typeof c.entry === 'object' ? c.entry : undefined) as PlaySpec['entry']
    if (entry?.membership && !MEMBERSHIPS.some(m => m.name === entry.membership)) return { ok: false, error: `${key}: no membership called ${entry.membership}.` }
    const players = (c.players && typeof c.players === 'object' ? c.players : {}) as Record<string, CardForm>
    for (const [k, f] of Object.entries(players)) {
      const bad = notCharacter(k)
      if (bad) return { ok: false, error: `${key}: ${bad}` }
      if (!(typeof f === 'number' ? Number.isFinite(f) && f >= -10 && f <= 30 : FORM_WORDS.includes(f))) return { ok: false, error: `${key}: ${k}’s form is ${FORM_WORDS.join(', ')} or a number.` }
    }
    const groups = Array.isArray(c.groups) ? c.groups as string[][] : []
    const grouped = groups.flat()
    if (!groups.length || groups.some(g => !Array.isArray(g) || g.length < 1 || g.length > 4)) return { ok: false, error: `${key}: groups of one to four players.` }
    if (new Set(grouped).size !== grouped.length) return { ok: false, error: `${key}: somebody is in two groups.` }
    for (const k of grouped) {
      const bad = notCharacter(k)
      if (bad) return { ok: false, error: `${key}: ${bad}` }
      if (!(k in players)) return { ok: false, error: `${key}: ${k} is in a group with no form.` }
    }
    if (Object.keys(players).some(k => !grouped.includes(k))) return { ok: false, error: `${key}: a player with form is in no group.` }
    const set = (Array.isArray(c.set) ? c.set : []) as { who: string; hole: number; gross: number }[]
    for (const s of set) {
      if (!(s.who in players)) return { ok: false, error: `${key}: a set piece for ${s.who}, who is not playing.` }
      if (!Number.isInteger(s.hole) || s.hole < 1 || s.hole > 18 || !Number.isInteger(s.gross) || s.gross < 1 || s.gross > 15) return { ok: false, error: `${key}: a set piece is a hole 1–18 and a gross 1–15.` }
    }
    const banter: Banter = { statuses: (c.statuses ?? {}) as Record<string, string>, comments: (c.comments ?? []) as Banter['comments'] }
    for (const b of banter.comments ?? []) {
      const bad = notCharacter(String(b.by))
      if (bad) return { ok: false, error: `${key}: ${bad}` }
    }
    const issue = banterIssue(banter, cast, grouped)
    if (issue) return { ok: false, error: `${key}: ${issue}` }
    out.push({ key, name, day, scoring: c.scoring, ...(entry ? { entry } : {}), players, groups, ...(set.length ? { set } : {}), certify: c.certify !== false, ...banter })
  }
  const cas: WeekCasual[] = []
  for (const c of casual) {
    const day = String(c.day ?? ''), time = String(c.time ?? ''), who = Array.isArray(c.who) ? c.who.map(String) : []
    if (!days.includes(day)) return { ok: false, error: `A casual time on ${day || 'no day'} is not in the week of ${monday}.` }
    if (!CLOCK.test(time)) return { ok: false, error: `A casual time on ${day}: the time is HH:MM.` }
    if (who.length < 2 || who.length > 4 || new Set(who).size !== who.length) return { ok: false, error: `A casual time on ${day}: two to four different players.` }
    for (const k of who) { const bad = notCharacter(k); if (bad) return { ok: false, error: `A casual time on ${day}: ${bad}` } }
    cas.push({ day, time, who })
  }
  // ── Streams v2 (D333): friendships, the club's notices, statuses on their own, talk under results ──
  const friends: [string, string][] = []
  for (const f of Array.isArray(r.friends) ? r.friends as unknown[] : []) {
    const [a, b] = Array.isArray(f) ? f.map(String) : []
    for (const k of [a, b]) { const bad = notCharacter(k ?? ''); if (bad) return { ok: false, error: `Friends: ${bad}` } }
    if (a === b) return { ok: false, error: `Friends: ${a} with themselves.` }
    friends.push([a, b])
  }
  if (friends.length > 60) return { ok: false, error: 'Friends: at most 60 pairs.' }
  const keys = new Set<string>()
  const talk = (label: string, list: unknown): WeekTalk[] | string => {
    const out: WeekTalk[] = []
    for (const t of Array.isArray(list) ? list as Record<string, unknown>[] : []) {
      const by = String(t.by ?? ''), text = String(t.text ?? '').trim()
      const bad = notCharacter(by)
      if (bad) return `${label}: ${bad}`
      if (!text || [...text].length > BANTER_COMMENT_MAX) return `${label}: ${by}’s comment is empty or over ${BANTER_COMMENT_MAX} characters.`
      out.push({ by, text })
    }
    return out
  }
  const posts: WeekPost[] = []
  for (const p of Array.isArray(r.posts) ? r.posts as Record<string, unknown>[] : []) {
    const key = String(p.key ?? ''), by = String(p.by ?? ''), day = String(p.day ?? ''), text = String(p.text ?? '').trim()
    if (!KEY.test(key) || keys.has(key)) return { ok: false, error: `A post’s key, ${key || 'none'}, is missing or used twice.` }
    keys.add(key)
    const bad = notCharacter(by)
    if (bad) return { ok: false, error: `${key}: ${bad}` }
    const who = cast.find(c => c.key === by)
    if (!who?.officer && !who?.clubhouse) return { ok: false, error: `${key}: only an Officer or Clubhouse character posts to club.stream (D325).` }
    if (!days.includes(day)) return { ok: false, error: `${key}: its day is not in the week of ${monday}.` }
    if (p.time !== undefined && !CLOCK.test(String(p.time))) return { ok: false, error: `${key}: the time is HH:MM.` }
    if (!text || [...text].length > 1000) return { ok: false, error: `${key}: words of 1 to 1,000 characters.` }
    if (p.link !== undefined && !/^https:\/\/[^\s]+\.[^\s]+$/.test(String(p.link))) return { ok: false, error: `${key}: a link is https://…` }
    const comments = talk(key, p.comments)
    if (typeof comments === 'string') return { ok: false, error: comments }
    posts.push({ key, by, day, text, ...(p.time ? { time: String(p.time) } : {}), ...(p.title ? { title: String(p.title).slice(0, 80) } : {}), ...(p.link ? { link: String(p.link) } : {}), ...(comments.length ? { comments } : {}) })
  }
  const groups: WeekGroup[] = []
  const friendOf = (a: string, b: string) => friends.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
  for (const g of Array.isArray(r.groups) ? r.groups as Record<string, unknown>[] : []) {
    const key = String(g.key ?? ''), name = String(g.name ?? '').trim(), by = String(g.by ?? '')
    const members = Array.isArray(g.members) ? [...new Set((g.members as unknown[]).map(String))].filter(m => m !== by) : []
    if (!KEY.test(key) || keys.has(key)) return { ok: false, error: `A group’s key, ${key || 'none'}, is missing or used twice.` }
    keys.add(key)
    if (!name || [...name].length > 40) return { ok: false, error: `${key}: a name of 1 to 40 characters.` }
    for (const k of [by, ...members]) { const bad = notCharacter(k); if (bad) return { ok: false, error: `${key}: ${bad}` } }
    const notFriend = members.find(m => !friendOf(by, m))
    if (notFriend) return { ok: false, error: `${key}: ${notFriend} is not a friend of ${by} — a group is made with friends (D343).` }
    groups.push({ key, name, by, members })
  }
  const inGroup = (gk: string, who: string) => { const g = groups.find(x => x.key === gk); return !!g && (g.by === who || g.members.includes(who)) }
  const own: WeekOwn[] = []
  for (const o of Array.isArray(r.own) ? r.own as Record<string, unknown>[] : []) {
    const key = String(o.key ?? ''), by = String(o.by ?? ''), day = String(o.day ?? ''), text = String(o.text ?? '').trim()
    if (!KEY.test(key) || keys.has(key)) return { ok: false, error: `A status’s key, ${key || 'none'}, is missing or used twice.` }
    keys.add(key)
    const bad = notCharacter(by)
    if (bad) return { ok: false, error: `${key}: ${bad}` }
    if (!days.includes(day)) return { ok: false, error: `${key}: its day is not in the week of ${monday}.` }
    if (o.time !== undefined && !CLOCK.test(String(o.time))) return { ok: false, error: `${key}: the time is HH:MM.` }
    if (!text || [...text].length > OWN_STATUS_LIMIT) return { ok: false, error: `${key}: a status of 1 to ${OWN_STATUS_LIMIT} characters.` }
    const comments = talk(key, o.comments)
    if (typeof comments === 'string') return { ok: false, error: comments }
    const group = String(o.group ?? '')
    if (!inGroup(group, by)) return { ok: false, error: `${key}: posted in ${group || 'no group'}, which ${by} is not in (D343).` }
    const outside = comments.find(c => !inGroup(group, c.by))
    if (outside) return { ok: false, error: `${key}: ${outside.by} comments but is not in ${group}.` }
    own.push({ key, by, day, text, group, ...(o.time ? { time: String(o.time) } : {}), ...(comments.length ? { comments } : {}) })
  }
  const results: WeekResult[] = []
  for (const x of Array.isArray(r.results) ? r.results as Record<string, unknown>[] : []) {
    const key = String(x.key ?? ''), winner = x.winner === undefined ? undefined : String(x.winner)
    if (!KEY.test(key) || keys.has(key)) return { ok: false, error: `A result’s key, ${key || 'none'}, is missing or used twice.` }
    keys.add(key)
    const bad = winner === undefined ? null : notCharacter(winner)
    if (bad) return { ok: false, error: `${key}: ${bad}` }
    const comments = talk(key, x.comments)
    if (typeof comments === 'string') return { ok: false, error: comments }
    if (!comments.length) return { ok: false, error: `${key}: something said under the result.` }
    results.push({ key, ...(winner ? { winner } : {}), comments })
  }
  const events: WeekEvent[] = []
  const lastDay = dayOffset(monday, EVENT_AHEAD_DAYS)
  for (const e of Array.isArray(r.events) ? r.events as Record<string, unknown>[] : []) {
    const key = String(e.key ?? '')
    if (!KEY.test(key) || keys.has(key)) return { ok: false, error: `An event’s key, ${key || 'none'}, is missing or used twice.` }
    keys.add(key)
    const ev: WeekEvent = {
      key, title: String(e.title ?? '').trim(), type: String(e.type ?? '') as ClubEventType, day: String(e.day ?? ''),
      ...(e.endsOn ? { endsOn: String(e.endsOn) } : {}), ...(e.start ? { start: String(e.start) } : {}), ...(e.end ? { end: String(e.end) } : {}),
      ...(e.place ? { place: String(e.place) } : {}), ...(e.notes ? { notes: String(e.notes) } : {}),
      ...(e.office === true ? { office: true } : {}), ...(e.blocksSheet === true ? { blocksSheet: true } : {}),
    }
    if (!WEEK_DAY.test(ev.day) || ev.day < monday || ev.day > lastDay) return { ok: false, error: `${key}: its day is from ${monday} to ${lastDay}.` }
    // The club's own rule for an event — the one the Clubhouse's panel is held to.
    const why = noteIssue(readClubNote(eventDraft(ev)))
    if (why) return { ok: false, error: `${key}: ${why}` }
    events.push(ev)
  }
  return {
    ok: true,
    week: {
      week: monday, title: String(r.title ?? '').trim() || `Week of ${monday}`, competitions: out, casual: cas,
      ...(friends.length ? { friends } : {}), ...(groups.length ? { groups } : {}), ...(posts.length ? { posts } : {}), ...(own.length ? { own } : {}), ...(results.length ? { results } : {}),
      ...(events.length ? { events } : {}),
    },
  }
}

/** A status on its own (lib/feed.ts OWN_STATUS_MAX) — repeated here only to check a file; the feed checks again. */
export const OWN_STATUS_LIMIT = 280

/** One thing a week does, with a hash of what it is — a step recorded under a different hash is done again. */
export interface WeekStep { id: string; label: string; hash: string; /** The day it can be done from (a competition's own day). */ from: string | null }

export function weekSteps(w: WeekFile): WeekStep[] {
  const hash = (v: unknown) => String(seedHash(JSON.stringify(v)))
  return [
    ...w.competitions.flatMap(c => [
      { id: `comp:${c.key}`, label: `${c.name} played${c.certify ? ' and certified' : ''}`, hash: hash({ ...c, statuses: undefined, comments: undefined }), from: c.day },
      ...((c.statuses && Object.keys(c.statuses).length) || c.comments?.length
        ? [{ id: `banter:${c.key}`, label: `${c.name}: statuses and comments`, hash: hash({ s: c.statuses, c: c.comments }), from: c.day }]
        : []),
    ]),
    ...w.casual.map(c => ({ id: `casual:${c.day}@${c.time}:${c.who.join('+')}`, label: `${c.who.join(', ')} booked on ${c.day}`, hash: hash(c), from: null })),
    ...(w.friends?.length ? [{ id: 'friends', label: `${w.friends.length} friendships`, hash: hash(w.friends), from: null }] : []),
    ...(w.groups ?? []).map(g => ({ id: `group:${g.key}`, label: `The ${g.name} group`, hash: hash(g), from: null })),
    ...(w.posts ?? []).map(p => ({ id: `post:${p.key}`, label: `${p.title ?? 'A notice'} in club.stream`, hash: hash(p), from: p.day })),
    ...(w.own ?? []).map(o => ({ id: `own:${o.key}`, label: `A status by ${o.by}`, hash: hash(o), from: o.day })),
    ...(w.results ?? []).map(x => ({ id: `result:${x.key}`, label: x.winner ? `Talk under ${x.winner}’s result` : 'Talk under the latest match play result', hash: hash(x), from: null })),
    ...(w.events ?? []).map(e => ({ id: `event:${e.key}`, label: `${e.title} on the calendar`, hash: hash(e), from: null })),
  ]
}

/** Where a week stands: each step done, to do, or waiting for its day; and the line to say. */
export function weekStatus(steps: readonly WeekStep[], recorded: ReadonlyMap<string, string>, today: string): { done: number; total: number; waitingFor: string | null; state: 'loaded' | 'partly' | 'none' } {
  const isDone = (s: WeekStep) => recorded.get(s.id) === s.hash
  const done = steps.filter(isDone).length
  const waiting = steps.filter(s => !isDone(s) && s.from && s.from > today).map(s => s.from!).sort()[0] ?? null
  return { done, total: steps.length, waitingFor: waiting, state: done === steps.length ? 'loaded' : done === 0 ? 'none' : 'partly' }
}
