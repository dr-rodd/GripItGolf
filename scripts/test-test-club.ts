/**
 * The test club (D308–D317): the email guard, the keep-list and the wipe
 * (lib/testClub.ts, app/admin/test-club/wipe.ts on a stand-in store), and
 * the wiring read off the source — one sender for Resend, no demo address
 * ever handed to Supabase, test events kept out of platform figures.
 *
 *   npx tsx scripts/test-test-club.ts
 */
import fs from 'fs'
import path from 'path'
import { undeliverable } from '../lib/emailGuard'
import {
  readKeepList, rowsToWipe, wipeConfirmed, outsideUnchanged, testEmail, countsOnPlatform,
  CLUB_TABLES, PINTS_SLUG, TEST_CLUB_NOT_READY, type Counts,
} from '../lib/testClub'
import { previewWipe, runWipe, type WipeStore, type TestClub } from '../app/admin/test-club/wipe'
import {
  readCharacters, readDenyList, deniedName, casualPlan, memberNumber, MEMBERSHIPS, TEST_LABELS, DEFAULT_MEMBERSHIP, type Character,
} from '../lib/testClub'
import { usernameIssue } from '../lib/account'
import { LIST_FILTERS } from '../lib/clubhouse'
import { seasonPlan, groupsOf, banterIssue, dotPlan, type Banter } from '../lib/testClub'
import { makeCard, holePoints, targetOver, seeded, extraHoleGross } from '../lib/testClubCards'
import { scoreMatch, type CourseHole, type MatchPlayerSpec } from '../lib/testClubMatch'
import { matchPlayPlan, stageOf, readWeek, weekSteps, weekStatus, weekDays, eventDraft } from '../lib/testClub'
import { WEEKS } from '../data/test-club/weeks'
import type { WipeRow } from '../lib/testClub'

let passed = 0, failed = 0
const failures: string[] = []
function ok(c: boolean, label: string) {
  if (c) { passed++; return }
  failed++; failures.push(label); console.log(`  ✗ ${label}`)
}
function eq<T>(a: T, b: T, label: string) {
  const same = JSON.stringify(a) === JSON.stringify(b)
  if (!same) console.log(`    got      ${JSON.stringify(a)}\n    expected ${JSON.stringify(b)}`)
  ok(same, label)
}
function section(s: string) { console.log(`\n${s}`) }
const read = (f: string) => fs.readFileSync(f, 'utf8')

/** Every .ts/.tsx file under the given folders. */
function sources(dirs: string[]): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p) }
      else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
    }
  }
  for (const d of dirs) walk(d)
  return out
}

// ─── The email guard (D308) ─────────────────────────────────────

function guardTests() {
  section('Nothing is sent to an address nobody can receive at (D308)')
  ok(undeliverable('jed.bartlet@pints.greendot.invalid'), 'a .invalid address is refused')
  ok(undeliverable('JED@PINTS.GREENDOT.INVALID'), 'whatever its case')
  ok(undeliverable('x@pints.greendot.invalid.'), 'with a trailing dot')
  ok(undeliverable('a@b.test') && undeliverable('a@b.example') && undeliverable('a@localhost'), 'the other reserved names too')
  ok(!undeliverable('ross@example.com'), 'example.com is a real domain — sent')
  ok(!undeliverable('someone@gmail.com'), 'a real address is sent')
  ok(!undeliverable('someone@invalid.ie'), 'invalid as a name, not the domain, is sent')
  ok(!undeliverable('') && !undeliverable(null) && !undeliverable('no-at-sign'), 'nothing to read is not refused (the sender’s own checks)')
  eq(testEmail('jed.bartlet', PINTS_SLUG), 'jed.bartlet@pints.greendot.invalid', 'a character’s address')
  ok(undeliverable(testEmail('cj.cregg', PINTS_SLUG)), 'every character’s address is one the guard refuses')

  section('One sender for Resend — lib/sendEmail.ts')
  const files = sources(['app', 'lib'])
  const sends = files.filter(f => /\.emails\.send\(/.test(read(f)))
  eq(sends.map(f => f.split(path.sep).join('/')), ['lib/sendEmail.ts'], 'only lib/sendEmail.ts sends through Resend')
  const resends = files.filter(f => /new Resend\(/.test(read(f))).map(f => f.split(path.sep).join('/')).sort()
  eq(resends, ['app/admin/EmailCount.tsx', 'lib/sendEmail.ts'], 'Resend is made only by the sender and the admin’s count (which only lists)')
  const sender = read('lib/sendEmail.ts')
  ok(sender.indexOf('undeliverable(email.to)') > -1 && sender.indexOf('undeliverable(email.to)') < sender.indexOf('.emails.send('),
    'the sender asks the guard before Resend')
  for (const f of ['app/api/club/store.ts', 'app/api/event/resetStore.ts', 'app/api/trip-confirmation/route.ts']) {
    ok(/from '@\/lib\/sendEmail'/.test(read(f)), `${f} sends through lib/sendEmail.ts`)
  }
  const confirm = read('app/api/trip-confirmation/route.ts')
  ok(confirm.indexOf('undeliverable(leadEmail)') > -1 && confirm.indexOf('undeliverable(leadEmail)') < confirm.indexOf("update({ confirmation_sent_at"),
    'a demo lead email is turned away before the confirmation is claimed')

  section('No demo address is handed to Supabase to send a code (D308)')
  const client = read('lib/accountClient.ts')
  for (const fn of ['sendCode', 'sendForgotCode']) {
    const body = client.slice(client.indexOf(`export async function ${fn}(`))
    const guard = body.indexOf('undeliverable(email)')
    const firstCall = Math.min(...['phoneIdentity()', 'updateUser', 'codeForExisting'].map(s => { const i = body.indexOf(s); return i < 0 ? Infinity : i }))
    ok(guard > -1 && guard < firstCall, `${fn} refuses a demo address before anything is asked`)
  }
  const otpCallers = files.filter(f => /signInWithOtp\(|resetPasswordForEmail\(|inviteUserByEmail\(/.test(read(f))).map(f => f.split(path.sep).join('/'))
  eq(otpCallers, ['lib/accountClient.ts'], 'Supabase is asked to email a code from one file only')
}

// ─── The keep-list and the wipe's rules (D311, D314) ────────────

function ruleTests() {
  section('The keep-list')
  eq(readKeepList(' Ross \n@dave, ross\n\nniamh '), ['ross', 'dave', 'niamh'], 'trimmed, lower case, an @ dropped, no repeats')
  eq(readKeepList(''), [], 'empty is empty')

  section('Which list rows a wipe takes')
  const rows: WipeRow[] = [
    { id: 'r-ross', userId: 'u-ross' }, { id: 'r-dave', userId: 'u-dave' },
    { id: 'r-jed', userId: 'u-jed' }, { id: 'r-unlinked', userId: null },
  ]
  const plan = rowsToWipe(rows, new Set(['u-ross', 'u-dave', 'u-jed']), new Set(['u-jed']))
  eq(plan.kept, ['r-ross', 'r-dave'], 'the keep-list’s own rows stay')
  eq(plan.wipe, ['r-jed', 'r-unlinked'], 'a character goes even if typed into the keep-list; an unlinked row goes')
  eq(rowsToWipe(rows, new Set(), new Set()).kept, [], 'an empty keep-list keeps nobody')

  section('Confirming')
  ok(wipeConfirmed(' pints golf club ', 'Pints Golf Club'), 'the club’s name, case and spaces aside')
  ok(!wipeConfirmed('Pints', 'Pints Golf Club'), 'not part of it')

  section('Nothing outside changed')
  eq(outsideUnchanged({ trips: 10, players: 40 }, { trips: 10, players: 40 }), { same: true, changed: [] }, 'the same counts')
  eq(outsideUnchanged({ trips: 10, players: 40 }, { trips: 10, players: 41 }).changed, ['players'], 'a moved count is named')

  section('Platform figures (D316)')
  ok(!countsOnPlatform('t1', new Set(['t1'])), 'a test club’s trip is not counted')
  ok(countsOnPlatform('t2', new Set(['t1'])), 'any other trip is')
  ok(CLUB_TABLES.every(t => t.startsWith('club_') || t.startsWith('feed_') || t.startsWith('test_')), 'the wipe’s tables are the club’s own')
}

// ─── The wipe on a stand-in store ───────────────────────────────

interface Fake {
  club: TestClub | null | 'not_ready'
  keep: { userId: string; username: string }[]
  fictional: string[]
  rows: WipeRow[]
  events: string[]
  /** Rows outside the club — the wipe must never change these. */
  outside: Counts
  deletedEvents: string[]
  deletedRows: string[]
  deletedAccounts: string[]
  clubRowsCleared: string[]
}

function fake(over: Partial<Fake> = {}): { f: Fake; store: WipeStore } {
  const f: Fake = {
    club: { id: 'pints', name: 'Pints Golf Club', slug: 'pints-golf-club', isTest: true },
    keep: [{ userId: 'u-ross', username: 'ross' }],
    fictional: ['u-jed', 'u-cj'],
    rows: [{ id: 'r-ross', userId: 'u-ross' }, { id: 'r-jed', userId: 'u-jed' }, { id: 'r-cj', userId: 'u-cj' }, { id: 'r-old', userId: null }],
    events: ['e1', 'e2', 'e3'],
    outside: { trips: 50, players: 400, club_members: 120 },
    deletedEvents: [], deletedRows: [], deletedAccounts: [], clubRowsCleared: [],
    ...over,
  }
  const store: WipeStore = {
    async club() { return f.club },
    async keepList() { return f.keep },
    async fictionalIds() { return f.fictional.filter(id => !f.deletedAccounts.includes(id)) },
    async listRows() { return f.rows.filter(r => !f.deletedRows.includes(r.id)) },
    async eventIds() { return f.events.filter(e => !f.deletedEvents.includes(e)) },
    async clubRowCounts() { return { club_events: 4 } },
    async outsideCounts() { return { ...f.outside } },
    async deleteEvent(id) { f.deletedEvents.push(id); return null },
    async deleteClubRows(id) { f.clubRowsCleared.push(id) },
    async deleteListRows(ids) { f.deletedRows.push(...ids) },
    async deleteAccount(id) { f.deletedAccounts.push(id) },
  }
  return { f, store }
}

async function wipeTests() {
  section('Wiping a test club')
  {
    const { f, store } = fake()
    const r = await runWipe(store, 'pints', 'Pints Golf Club', Date.now() + 60_000)
    ok(r.ok && r.done, 'done in one press')
    eq(f.deletedEvents, ['e1', 'e2', 'e3'], 'every event under the club')
    eq(f.clubRowsCleared, ['pints'], 'the club’s own rows')
    eq(f.deletedRows.sort(), ['r-cj', 'r-jed', 'r-old'], 'every list row but the keep-list’s')
    ok(!f.deletedRows.includes('r-ross'), 'Ross’s own row stays')
    eq(f.deletedAccounts.sort(), ['u-cj', 'u-jed'], 'the fictional accounts')
    ok(!f.deletedAccounts.includes('u-ross'), 'a keep-list account is never deleted')
    ok(r.ok && r.changed.length === 0, 'nothing outside changed')
  }
  {
    const { f, store } = fake({ fictional: ['u-jed', 'u-ross'] })
    await runWipe(store, 'pints', 'Pints Golf Club', Date.now() + 60_000)
    ok(!f.deletedAccounts.includes('u-ross'), 'even marked fictional by mistake, a keep-list account is never deleted (D314)')
  }

  section('Refused')
  {
    const { f, store } = fake({ club: { id: 'lahinch', name: 'Lahinch', slug: 'lahinch', isTest: false } })
    const r = await runWipe(store, 'lahinch', 'Lahinch', Date.now() + 60_000)
    ok(!r.ok && /not a test club/.test(r.error), 'a club that is not a test club')
    ok(f.deletedEvents.length + f.deletedRows.length + f.deletedAccounts.length + f.clubRowsCleared.length === 0, 'and nothing touched')
    const p = await previewWipe(store, 'lahinch')
    ok(!p.ok, 'not even counted')
  }
  {
    const { f, store } = fake()
    const r = await runWipe(store, 'pints', 'Pints', Date.now() + 60_000)
    ok(!r.ok && /Type Pints Golf Club/.test(r.error), 'the name not typed exactly')
    ok(f.deletedEvents.length === 0, 'and nothing touched')
  }
  {
    const { store } = fake({ club: 'not_ready' })
    const r = await runWipe(store, 'pints', 'x', Date.now() + 60_000)
    ok(!r.ok && r.error === TEST_CLUB_NOT_READY, 'before migration 103: not set up yet')
  }

  section('Cut short, pressed again')
  {
    const { f, store } = fake()
    let t = 0
    const clock = () => (t += 10)
    const first = await runWipe(store, 'pints', 'Pints Golf Club', 25, clock)
    ok(first.ok && !first.done, 'stops at the deadline and says so')
    ok(f.deletedEvents.length > 0 && f.deletedEvents.length < 3, 'partway through the events')
    eq(f.deletedRows, [], 'the list untouched until the events are gone')
    const second = await runWipe(store, 'pints', 'Pints Golf Club', Date.now() + 60_000)
    ok(second.ok && second.done, 'the second press finishes')
    eq(f.deletedEvents.sort(), ['e1', 'e2', 'e3'], 'every event once')
  }

  section('The preview')
  {
    const { f, store } = fake()
    const p = await previewWipe(store, 'pints')
    ok(p.ok, 'counted')
    if (p.ok) {
      eq([p.preview.events, p.preview.listRows, p.preview.keptRows, p.preview.fictionalAccounts], [3, 3, 1, 2], 'events, rows going, rows kept, characters')
      eq(p.preview.keep, [{ userId: 'u-ross', username: 'ross', onList: true }], 'the keep-list, on the list')
    }
    ok(f.deletedEvents.length + f.deletedRows.length === 0, 'reads only')
  }
}

// ─── The wiring ─────────────────────────────────────────────────

function wiringTests() {
  section('Migration 103')
  const m = read('supabase/migrations/20260101000103_test_club.sql')
  ok(/ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false/.test(m), 'clubs.is_test, off by default')
  ok(m.includes(`WHERE slug = '${PINTS_SLUG}'`), 'Pints switched on, by its address')
  for (const t of ['test_accounts', 'test_club_keep', 'test_week_loads']) {
    ok(new RegExp(`REVOKE ALL ON public\\.${t} FROM anon, authenticated`).test(m), `${t} closed to phones`)
  }
  ok(/-- UNDO/.test(m), 'it carries its undo')

  section('Platform figures (D316)')
  ok(/testTripIds\(db\)/.test(read('app/admin/trips/page.tsx')), 'the admin’s Trips page leaves test events out of its counts')
  ok(/isTestTrip\(admin, tripId\)/.test(read('app/api/golf-ireland/sync.ts')), 'Golf Ireland never reads a test club’s league')

  section('The admin page')
  ok(read('app/admin/AdminShell.tsx').includes("href: '/admin/test-club'"), 'Test club is a tab')
  const actions = read('app/admin/test-club/actions.ts')
  const exported = [...actions.matchAll(/export async function (\w+)/g)].map(x => x[1])
  ok(exported.length >= 3 && exported.every(fn => {
    const body = actions.slice(actions.indexOf(`export async function ${fn}(`)).split(/\nexport /)[0]
    const gate = body.indexOf('if (!(await requireAdmin()))')
    return gate > -1 && gate < body.indexOf('createAdminClient()')
  }), 'every action asks requireAdmin() before it reads anything')
  ok(!/^'use server'/.test(read('app/admin/accounts.ts')), 'findAccount lives outside a server-action file (so it is no request anybody can make)')
}

// ─── The characters and the reseed (D309–D311, D315) ────────────

function castTests() {
  section('The characters (D309)')
  const deny = readDenyList(read('data/test-club/deny-list.txt'))
  ok(deny.length >= 10 && !deny.some(d => d.startsWith('#')), 'the deny-list reads, comments skipped')
  const r = readCharacters(JSON.parse(read('data/test-club/characters.json')), deny)
  ok(r.ok, `characters.json reads and passes the deny-list${r.ok ? '' : `: ${r.error}`}`)
  const cast: Character[] = r.ok ? r.cast : []
  eq(cast.length, 14, 'fourteen: eleven characters, Peggy for Elizabeth, Saul, and Ross’s two friends (D364)')
  eq(cast.filter(c => c.friend).map(c => c.key), ['dc', 'matt'], 'DC and Matt are the real friends — played like characters, nothing sexual about them (D364)')
  ok(cast.filter(c => c.friend).every(c => undeliverable(testEmail(c.username, PINTS_SLUG))), 'a friend’s seeded account is sent nothing either — the boys sign in with the shared password')
  eq(cast.find(c => c.key === 'jed')?.forms, ['wild'], 'Jed is only ever wild')
  ok(cast.find(c => c.key === 'dc')!.forms!.filter(f => f === 'good' || f === 'hot').length > cast.find(c => c.key === 'matt')!.forms!.filter(f => f === 'good' || f === 'hot').length, 'DC plays like a 3.3 grinder; Matt’s game is leaving him')
  const badForms = readCharacters({ characters: [{ ...cast[0], forms: ['legendary'] }] }, deny)
  ok(!badForms.ok && /forms/.test(badForms.error), 'a form that is not a card form is refused')
  for (const c of cast) {
    ok(usernameIssue(c.username) === null, `${c.name}: a username the site itself accepts`)
    ok(undeliverable(testEmail(c.username, PINTS_SLUG)), `${c.name}: an address nothing is sent to`)
  }
  ok(cast.some(c => c.handicap < 0), 'a plus handicap among them (stored below zero)')
  eq(cast.filter(c => c.gender === 'F').length, 4, 'four women, for the ladies’ competitions')
  eq(cast.filter(c => c.clubhouse && c.officer).map(c => c.key), ['cj'], 'CJ is the office — never Ross’s name on the log')
  ok(cast.every(c => MEMBERSHIPS.some(m => m.name === c.membership)), 'every membership is one the reseed makes')
  ok(MEMBERSHIPS.some(m => m.junior) && MEMBERSHIPS.some(m => m.name === DEFAULT_MEMBERSHIP), 'a Junior membership, and the keep-list’s default')
  ok(TEST_LABELS.length >= 2 && TEST_LABELS.length <= 3, 'two or three labels')

  section('The deny-list catches a real name (D309)')
  eq(deniedName('Martin Sheen', deny), 'Martin Sheen', 'a real name, whole')
  eq(deniedName('Sir martin  sheen jr', deny), 'Martin Sheen', 'case and spacing aside, inside a longer name')
  eq(deniedName('Martina Sheener', deny), null, 'never part of a word')
  const planted = readCharacters({ characters: [{ ...cast[0], name: 'Rory McIlroy' }] }, deny)
  ok(!planted.ok && /real person/.test(planted.error), 'a character given a real name is refused')
  const clash = readCharacters({ characters: [cast[0], { ...cast[1], username: cast[0]?.username }] }, deny)
  ok(!clash.ok, 'two characters with one username are refused')

  section('Numbers on the list')
  eq([memberNumber(0), memberNumber(10)], ['T01', 'T11'], 'T01… — never a real member’s')

  section('The coming week’s casual tee times')
  const plan = casualPlan(cast, '2026-11-24')
  eq(JSON.stringify(plan), JSON.stringify(casualPlan(cast, '2026-11-24')), 'the same every reseed')
  ok(plan.length >= 5 && plan.every(p => p.who.length >= 2 && p.who.length <= 3), 'twos and threes, most days')
  ok(plan.every(p => p.day > '2026-11-24' && p.day <= '2026-12-01'), 'the next seven days')
  ok(plan.every(p => p.time >= '08:30' && p.time <= '14:00'), 'a daytime wish, never before half eight')
  const sat = plan.filter(p => new Date(`${p.day}T12:00:00Z`).getUTCDay() === 6)
  ok(sat.every(p => p.who.every(k => cast.find(c => c.key === k)?.membership !== '6 Day')), 'a 6 Day member never on a Saturday')
  ok(plan.every(p => { const seen = plan.filter(q => q.day === p.day).flatMap(q => q.who); return new Set(seen).size === seen.length }), 'nobody twice in a day')
  ok(plan.every(p => p.who.every(k => cast.some(c => c.key === k))), 'characters only — never a real member (D314)')

  section('A club keeps its owner through a wipe')
  const rows = rowsToWipe([{ id: 'r-owner', userId: 'u-ross', owner: true }, { id: 'r-x', userId: 'u-x' }], new Set(), new Set())
  eq(rows.kept, ['r-owner'], 'the owner’s row stays, keep-list or not')
}

function seedWiringTests() {
  section('The reseed (D310, D311)')
  const seed = read('app/admin/test-club/seed.ts')
  ok(/createUser\(\{[\s\S]*?email_confirm: true/.test(seed), 'accounts are made with the email already confirmed')
  ok(/testEmail\(c\.username, club\.slug\)/.test(seed), 'on the .invalid domain')
  ok(/password: testPassword\(\)!/.test(seed), 'made with the shared password')
  ok(!/updateUserById/.test(seed), 'a reseed never resets a password — that ends the account’s sessions, and with them every token held')
  const calls = read('app/admin/test-club/characterCalls.ts')
  ok(/getUser\(held\.token\)/.test(calls), 'a token kept from an earlier press is checked before it is used')
  ok(/updateUserById\(account\.id, \{ password \}\)/.test(calls) && calls.indexOf('updateUserById') > calls.indexOf('passwordSignIn(email, password)'), 'a password changed in Vercel is brought into line only when the sign-in is refused')
  const casualSrc = read('app/admin/test-club/casual.ts')
  ok(/club_tee_bookings'\)\.select\('id'\)/.test(casualSrc) && casualSrc.indexOf("from('club_tee_bookings')") < casualSrc.indexOf('characterToken(testEmail(first.username'), 'casual times already booked are found without signing in')
  ok(/bookCasual\(/.test(seed), 'the reseed books its coming week through the one casual booker')
  ok(/if \(!testPassword\(\)\) throw/.test(seed), 'refused without TEST_CLUB_PASSWORD')
  ok(!/sendEmail|signInWithOtp|inviteUserByEmail|generateLink/.test(seed), 'sends nothing')
  ok(/callAs\(teeTimesRoute/.test(casualSrc), 'tee times are booked through the club’s own route, as the character')
  ok(/process\.env\.TEST_CLUB_PASSWORD/.test(read('app/admin/test-club/characterCalls.ts')), 'characters sign in with TEST_CLUB_PASSWORD')
  const actions = read('app/admin/test-club/actions.ts')
  ok(/data\/test-club\/characters\.json/.test(actions), 'the reseed reads the committed cast')

  section('The Demo pill and the Fictional filter (D315)')
  ok(LIST_FILTERS.some(f => f.key === 'fictional' && f.label === 'Fictional'), 'Fictional is a filter')
  ok(/case 'fictional': q = live\(\)\.in\('user_id'/.test(read('app/api/club/store.ts')), 'it finds the club’s characters')
  ok(/f\.key !== 'fictional' \|\| fictional/.test(read('app/clubhouse/[slug]/members/MembersGrid.tsx')), 'offered only where the club has characters')
  for (const f of ['app/clubhouse/[slug]/members/MembersGrid.tsx', 'app/club/[slug]/ClubTeeTimes.tsx', 'app/clubhouse/[slug]/tee-sheet/TeeSheet.tsx', 'app/club/[slug]/comp/[code]/CompTeeSheet.tsx']) {
    ok(/<DemoPill/.test(read(f)), `${f.split('/').slice(-1)[0]} draws the Demo pill`)
  }
  const pill = read('app/components/DemoPill.tsx')
  ok(/t-label/.test(pill) && /bg-tint/.test(pill) && /text-bark/.test(pill), 'the pill: t-label, the tint, bark text')
}

// ─── The season and its cards (D311, D312) ──────────────────────

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5]
const SIS = [7, 1, 15, 11, 3, 13, 17, 5, 9, 8, 16, 2, 10, 4, 14, 18, 6, 12]
const HOLES = PARS.map((par, i) => ({ number: i + 1, par, si: SIS[i] }))
const points = (card: { hole: number; gross: number }[], ch: number) =>
  card.reduce((t, h) => t + holePoints(h.gross, PARS[h.hole - 1], SIS[h.hole - 1], ch), 0)
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

function cardTests() {
  section('A card follows handicap and form (D312)')
  const card = makeCard({ holes: HOLES, courseHcp: 14, form: 'steady', seed: 'a' })
  eq(card.map(h => h.hole), HOLES.map(h => h.number), 'eighteen holes, in order')
  eq(JSON.stringify(card), JSON.stringify(makeCard({ holes: HOLES, courseHcp: 14, form: 'steady', seed: 'a' })), 'the same seed, the same card — a week loaded twice changes nothing')
  ok(JSON.stringify(card) !== JSON.stringify(makeCard({ holes: HOLES, courseHcp: 14, form: 'steady', seed: 'b' })), 'another seed, another card')
  const many = (ch: number, form: Parameters<typeof makeCard>[0]['form']) => Array.from({ length: 150 }, (_, i) => points(makeCard({ holes: HOLES, courseHcp: ch, form, seed: `m${i}` }), ch))
  const scratch = median(many(0, 'steady')), mid = median(many(14, 'steady')), high = median(many(32, 'steady'))
  ok(scratch >= 33 && scratch <= 37, `a scratch golfer about 35 points (${scratch})`)
  ok(mid >= 30 && mid <= 35, `a 14 handicap about 33 (${mid})`)
  ok(high >= 27 && high <= 33, `a 32 handicap about 31 (${high})`)
  ok(median(many(14, 'hot')) > median(many(14, 'poor')) + 3, 'hot beats poor by a distance')
  const wild = many(3, 'wild'), steady = many(3, 'steady')
  const spread = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length * 0.9)] - s[Math.floor(s.length * 0.1)] }
  ok(spread(wild) > spread(steady) * 1.5, 'wild form swings (Jed)')
  eq(targetOver(10, 4, seeded('x')), 4, 'a number form is exact')
  const plus = makeCard({ holes: HOLES, courseHcp: -1, form: 0, seed: 'p' })
  eq(plus.reduce((t, h) => t + h.gross, 0), 71, 'a plus 1 playing to handicap breaks par by one — they give a shot back (on SI 18)')
  eq(plus.find(h => h.hole === 16)?.gross, 2, 'the shot goes back on the stroke index 18 hole')
  const all = Array.from({ length: 300 }, (_, i) => makeCard({ holes: HOLES, courseHcp: 36, form: 'awful', seed: `w${i}` })).flat()
  ok(all.every(h => h.gross >= 2 && h.gross <= PARS[h.hole - 1] + 2 + 4), 'never below two, never more than four over nett par on a hole')
  const set = makeCard({ holes: HOLES, courseHcp: 3, form: 'awful', seed: 's', set: [{ hole: 18, gross: 4 }] })
  eq(set.find(h => h.hole === 18)?.gross, 4, 'a set piece is what the card says — Jed’s 4 on 18')

  section('The season the reseed plays (D311)')
  const cast = (readCharacters(JSON.parse(read('data/test-club/characters.json')), []) as { ok: true; cast: Character[] }).cast
  const plan = seasonPlan(cast, '2026-11-24')
  eq(plan.length, 8, 'eight competitions')
  ok(plan.every(p => p.day < '2026-11-24' && p.day >= '2026-09-29'), 'all in the eight weeks before today')
  ok(plan.every((p, i) => i === 0 || plan[i - 1].day <= p.day), 'in date order')
  eq(new Set(plan.map(p => p.key)).size, 8, 'each with its own key')
  ok(plan.every(p => p.certify), 'all certified, so Results and Golfer of the Year have a season')
  const sats = plan.filter(p => new Date(`${p.day}T12:00:00Z`).getUTCDay() === 6)
  eq(sats.length, 6, 'six Saturdays')
  const sixDay = cast.filter(c => c.membership === '6 Day').map(c => c.key)
  ok(sixDay.length > 0 && sats.every(p => !p.groups.flat().some(k => sixDay.includes(k))), 'a 6 Day member never on a Saturday')
  const ladies = plan.find(p => p.entry?.genders?.[0] === 'F')
  ok(!!ladies && ladies.groups.flat().every(k => cast.find(c => c.key === k)?.gender === 'F'), 'a ladies’ competition, women only')
  const seniors = plan.find(p => p.entry?.membership === 'Senior')
  ok(!!seniors && seniors.groups.flat().every(k => cast.find(c => c.key === k)?.membership === 'Senior'), 'a seniors’ competition, Senior members only')
  ok(plan.some(p => p.set?.some(x => x.who === 'jed' && x.hole === 18 && x.gross === 4)), 'Jed’s suspicious 4 on 18 is in it')
  ok(plan.every(p => p.groups.every(g => g.length >= 2 && g.length <= 4)), 'groups of two to four, nobody alone')
  ok(plan.every(p => p.groups.flat().every(k => k in p.players)), 'every player has a form')
  ok(plan.every(p => p.groups.flat().every(k => cast.some(c => c.key === k))), 'characters only (D314)')
  eq(JSON.stringify(seasonPlan(cast, '2026-11-24')), JSON.stringify(plan), 'the same season every reseed')
  for (let n = 1; n <= 13; n++) {
    const g = groupsOf(Array.from({ length: n }, (_, i) => `p${i}`))
    ok(g.flat().length === n && g.every(x => x.length >= Math.min(2, n) && x.length <= 4), `${n} players: everybody in a group of two to four`)
  }
  eq(groupsOf(['a', 'b', 'c', 'd', 'e']).map(g => g.length), [3, 2], 'five: a three and a two')
  eq(groupsOf(['a', 'b', 'c', 'd', 'e', 'f', 'g']).map(g => g.length), [4, 3], 'seven: a four and a three')
  eq(groupsOf(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']).map(g => g.length), [3, 3, 3], 'nine: three threes')

  section('Playing a competition goes through the club’s own rules')
  const play = read('app/admin/test-club/play.ts')
  for (const fn of ['runNewCompetition', 'runBooking', 'runSign', 'runCertify']) ok(new RegExp(`await ${fn}\\(`).test(play), `${fn} — the route’s own rules`)
  ok(!/from\('scores'\)/.test(play), 'never writes the signed scores itself — finalising does')
  ok(/action: 'approve'/.test(play) && /action: 'mark'/.test(play), 'each player approves and each marker marks, on their own account')
  ok(/here\[\(i \+ 1\) % here\.length\]/.test(play), 'a card is marked by the next in the group — never the player')
  ok(/from: 'clubhouse'/.test(play), 'made from the Clubhouse, as the office makes them')
}

function banterTests() {
  section('The season’s banter (D313)')
  const cast = (readCharacters(JSON.parse(read('data/test-club/characters.json')), []) as { ok: true; cast: Character[] }).cast
  const deny = readDenyList(read('data/test-club/deny-list.txt'))
  const plan = seasonPlan(cast, '2026-11-24')
  const file = JSON.parse(read('data/test-club/season-banter.json')) as { competitions: Record<string, Banter> }
  eq(Object.keys(file.competitions).sort(), plan.map(p => p.key).sort(), 'banter for every competition of the season, and none else')
  for (const p of plan) {
    const b = file.competitions[p.key]
    const why = banterIssue(b, cast, p.groups.flat())
    ok(why === null, `${p.name}: every status by a player, every comment on a card that exists${why ? ` — ${why}` : ''}`)
  }
  const all = Object.values(file.competitions).flatMap(b => [...Object.values(b.statuses ?? {}), ...(b.comments ?? []).map(c => c.text)])
  ok(all.every(t => deniedName(t, deny) === null), 'no real living person named in any line')
  ok(all.length >= 80, `plenty of it (${all.length} lines)`)
  const jedEighteen = file.competitions['season-03'].comments ?? []
  ok(jedEighteen.some(c => c.on === 'jed' && c.by === 'cj' && /18/.test(c.text)), 'CJ calls out Jed’s 4 on 18')
  ok(Object.values(file.competitions).every(b => (b.comments ?? []).filter(c => c.by === 'tom').every(t => (b.comments ?? []).some(r => r.on === t.on && r.by !== 'tom' && (b.comments ?? []).indexOf(r) > (b.comments ?? []).indexOf(t)))), 'Old Tom is always answered on the same card, after him')

  section('Checking a competition’s banter')
  const players = ['jed', 'cj']
  ok(banterIssue({ statuses: { tom: 'x' } }, cast, players) !== null, 'a status for somebody who did not play is refused')
  ok(banterIssue({ comments: [{ on: 'tom', by: 'cj', text: 'x' }] }, cast, players) !== null, 'a comment on a card that does not exist is refused')
  ok(banterIssue({ comments: [{ on: 'jed', by: 'nobody', text: 'x' }] }, cast, players) !== null, 'a comment by somebody who is not a character is refused')
  ok(banterIssue({ statuses: { jed: 'x'.repeat(141) } }, cast, players) !== null, 'a status over 140 characters is refused')
  ok(banterIssue({ comments: [{ on: 'jed', by: 'cj', text: 'x'.repeat(281) }] }, cast, players) !== null, 'a comment over 280 characters is refused')

  section('Dots')
  const keys = plan[0].groups.flat()
  const dots = dotPlan(cast, keys, plan[0].key)
  ok(dots.every(d => d.by !== d.on), 'nobody dots their own card')
  ok(dots.every(d => keys.includes(d.on)), 'only cards in the competition')
  eq(dots.filter(d => d.by === 'jed').length, keys.filter(k => k !== 'jed').length, 'Jed (every card) dots every other card')
  eq(dots.filter(d => d.by === 'don').length, 0, 'Don (low) dots nothing')
  eq(JSON.stringify(dotPlan(cast, keys, plan[0].key)), JSON.stringify(dots), 'the same every time')

  section('Posted through the feed’s own route')
  const banter = read('app/admin/test-club/banter.ts')
  for (const a of ['card.status', 'comment', 'react']) ok(new RegExp(`action: '${a.replace('.', '\\.')}'`).test(banter), `${a} through /api/feed, as the character`)
  ok(!/\.insert\(/.test(banter) && !/\.upsert\(/.test(banter), 'never writes a feed row itself — only dates a comment to the afternoon, and takes old ones away')
  ok(/filter\('data->>text', 'eq'/.test(banter) && /from\('feed_dots'\)/.test(banter), 'a comment or dot already there is not posted twice')
  ok(/\.delete\(\)\.in\('id', gone\)/.test(banter) && banter.indexOf('.delete()') < banter.indexOf("action: 'card.status'"), 'a character’s comment the file no longer holds is taken away before the new ones go up')
  ok(/in\('author_id', characterIds\)/.test(banter) && /in\('parent_id', cardIds\)/.test(banter), 'only characters’ comments, only on the season’s cards — a real friend’s are never touched (D314)')
}

// ─── The match play, part-way through its draw (D311, s1c) ──────

function matchPlayTests() {
  section('The plan reads off today')
  const plan = matchPlayPlan('2026-11-24')
  ok(plan.madeOn < plan.closesOn && plan.closesOn < plan.deadlines[0], 'made, then entries close, then the first round is due')
  ok(plan.deadlines.every((d, i) => i === 0 || d > plan.deadlines[i - 1]), 'play-by dates run to the Final')
  eq(plan.deadlines.length, 4, 'four rounds — a field of sixteen')
  ok(plan.deadlines[0] < '2026-11-24' && plan.deadlines[1] < '2026-11-24', 'the first two rounds are past due — one match in the second is overdue')
  ok(plan.deadlines[2] > '2026-11-24', 'the semi-finals are still to come')
  eq(JSON.stringify(matchPlayPlan('2026-12-08')) === JSON.stringify(plan), false, 'a reseed later moves every date')
  eq([stageOf(plan, 1, 0), stageOf(plan, 1, 2), stageOf(plan, 2, 2), stageOf(plan, 2, 3), stageOf(plan, 3, 0)], ['finalised', 'finalised', 'live', 'waiting', 'waiting'], 'the stages: round one done, quarter-finals part-way')

  section('A match is scored hole by hole by the card’s own rules')
  const holes: CourseHole[] = PARS.map((par, i) => ({ number: i + 1, par, parLadies: null, si: SIS[i], siLadies: null }))
  const spec = (id: string, ch: number, receives: number, seed: string): MatchPlayerSpec => ({ id, gender: 'M', courseHcp: ch, receives, form: 'steady', seed })
  let extra = 0, settled = 0
  const results = new Set<string>()
  for (let i = 0; i < 400; i++) {
    const hcpA = 4 + (i % 12), hcpB = 6 + ((i * 7) % 14)
    const lo = Math.min(hcpA, hcpB)
    const m = scoreMatch({ holes, a: spec('a', hcpA, hcpA - lo, `m${i}:a`), b: spec('b', hcpB, hcpB - lo, `m${i}:b`) })
    if (m.state.settled && m.state.leader && m.state.result) settled++
    if (m.upTo > 18) extra++
    results.add(m.state.result ?? 'none')
    if (!m.rows.every(r => r.hole >= 1 && r.hole <= m.upTo && r.gross >= 2 && r.gross <= 15)) { ok(false, 'every score on a played hole, between 2 and 15'); break }
  }
  eq(settled, 400, 'every match is decided')
  ok(extra > 5 && extra < 120, `some go down the 19th, most do not (${extra} of 400)`)
  ok([...results].some(r => /^\d&\d$/.test(r)) && [...results].some(r => /up$/.test(r) || /at \d+/.test(r)), 'the margins read as a golfer reads them: 3&2, 1 up, at 19th')
  const a = scoreMatch({ holes, a: spec('a', 10, 0, 'x:a'), b: spec('b', 14, 4, 'x:b') })
  eq(JSON.stringify(a), JSON.stringify(scoreMatch({ holes, a: spec('a', 10, 0, 'x:a'), b: spec('b', 14, 4, 'x:b') })), 'the same match every time')
  const mid = scoreMatch({ holes, a: spec('a', 10, 0, 'y:a'), b: spec('b', 14, 4, 'y:b'), stopAfter: 9 })
  ok(!mid.state.settled && mid.upTo === 9 && mid.rows.length === 18, 'a match in play: nine holes, two players, nothing settled')
  eq(mid.rows.map(r => r.hole).sort((x, y) => x - y).join(), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9].join(), 'both players’ scores for each hole so far')
  for (let i = 0; i < 100; i++) {
    const live = scoreMatch({ holes, a: spec('a', 3, 0, `l${i}:a`), b: spec('b', 24, 21, `l${i}:b`), stopAfter: 9 })
    if (live.state.settled) { ok(false, 'a match stopped at nine holes is never settled'); break }
  }
  const x = [extraHoleGross(4, 5, 12, 's'), extraHoleGross(4, 5, 12, 's')]
  ok(x[0] === x[1] && x[0] >= 2 && x[0] <= 8, 'an extra hole is the same every time and an ordinary score')

  section('Played through the club’s own paths')
  const mp = read('app/admin/test-club/matchplay.ts')
  for (const fn of ['runNewMatchPlay', 'runMatchPlayEntry', 'makeDueDraw']) ok(new RegExp(`await ${fn}\\(`).test(mp), `${fn} — the route’s own rules`)
  ok(/at\(plan\.madeOn, '10:00'\)/.test(mp) && /at\(plan\.closesOn, '18:05'\)/.test(mp), 'made and drawn with the clock at those moments')
  ok(/recordWinner<StoredMatch>/.test(mp) && /toRow/.test(mp), 'the winner goes into the bracket through recordWinner, so the next round fills as it does on a phone')
  ok(/from\('match_scores'\)\.upsert/.test(mp) && /scoreMatch\(/.test(mp), 'the card is written as the phone writes it, from the one card model')
  ok(/seeding: 'handicap'/.test(mp), 'drawn by handicap — the best players have byes')
  ok(/writeMatchResult/.test(mp), 'each result into the feed')
  ok(/waiting'\) continue/.test(mp) && /stage === 'live'/.test(mp), 'a waiting match is left alone; one in play is not finalised')
  ok(/matchPlayEntryStore/.test(read('app/api/club/matchplay/route.ts')), 'the entry route uses the shared store')
  ok(read('app/admin/test-club/seed.ts').indexOf('playMatchPlay(') > read('app/admin/test-club/seed.ts').indexOf('postBanter('), 'after the season and its banter')
}

// ─── Week files (D312) ──────────────────────────────────────────

function weekTests() {
  const cast = (readCharacters(JSON.parse(read('data/test-club/characters.json')), []) as { ok: true; cast: Character[] }).cast
  const deny = readDenyList(read('data/test-club/deny-list.txt'))

  section('Every week file is registered, and reads')
  const files = fs.readdirSync('data/test-club/weeks').filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.replace('.json', '')).sort()
  eq(Object.keys(WEEKS).sort(), files, 'data/test-club/weeks/index.ts lists every file in the folder — and none that is not there')
  ok(files.length >= 1, 'at least the first week')
  for (const wk of files) {
    const parsed = readWeek(JSON.parse(read(`data/test-club/weeks/${wk}.json`)), cast)
    ok(parsed.ok, `${wk}.json reads${parsed.ok ? '' : `: ${parsed.error}`}`)
    if (!parsed.ok) continue
    const w = parsed.week
    eq(w.week, wk, `${wk}: named for its Monday`)
    const lines = w.competitions.flatMap(c => [...Object.values(c.statuses ?? {}), ...(c.comments ?? []).map(x => x.text)])
    ok(lines.every(t => deniedName(t, deny) === null), `${wk}: no real living person named`)
    for (const c of w.competitions) {
      const cs = c.comments ?? []
      ok(cs.filter(x => x.by === 'tom').every(t => cs.some((r, i) => r.on === t.on && r.by !== 'tom' && i > cs.indexOf(t))), `${c.name}: Old Tom is always answered on the same card`)
      ok(cs.filter(x => x.by === 'pierce').every(t => cs.some((r, i) => r.on === t.on && r.by !== 'pierce' && i > cs.indexOf(t))), `${c.name}: Pierce is always answered too`)
    }
    ok(w.competitions.every(c => !c.entry?.genders || c.groups.flat().every(k => cast.find(x => x.key === k)?.gender === 'F')), `${wk}: a ladies’ competition has only women`)
    ok(w.competitions.every(c => !c.entry?.membership || c.groups.flat().every(k => cast.find(x => x.key === k)?.membership === c.entry!.membership)), `${wk}: a membership’s competition has only its members`)
    const sixDay = cast.filter(c => c.membership === '6 Day').map(c => c.key)
    ok(w.competitions.every(c => new Date(`${c.day}T12:00:00Z`).getUTCDay() !== 6 || !c.groups.flat().some(k => sixDay.includes(k))), `${wk}: a 6 Day member never on a Saturday`)
    const talk = [...(w.posts ?? []).flatMap(p => [p.text, ...(p.comments ?? []).map(x => x.text)]), ...(w.own ?? []).flatMap(o => [o.text, ...(o.comments ?? []).map(x => x.text)]), ...(w.results ?? []).flatMap(x => x.comments.map(t => t.text))]
    ok(talk.every(t => deniedName(t, deny) === null), `${wk}: no real living person named in its notices and statuses`)
  }

  section('A week file that would touch a real member is refused (D314)')
  const base = JSON.parse(read('data/test-club/weeks/2026-11-23.json'))
  const withPlayer = (k: string) => { const b = JSON.parse(JSON.stringify(base)); b.competitions[0].players[k] = 'steady'; b.competitions[0].groups[0].push(k); return b }
  const real = readWeek(withPlayer('ross'), cast)
  ok(!real.ok && /real member/.test(real.error), 'a real friend among the players')
  const casualReal = JSON.parse(JSON.stringify(base)); casualReal.casual[0].who = ['don', 'ross']
  ok(!readWeek(casualReal, cast).ok, 'a real friend in a casual time')
  const commentReal = JSON.parse(JSON.stringify(base)); commentReal.competitions[0].comments.push({ on: 'jed', by: 'ross', text: 'hello' })
  ok(!readWeek(commentReal, cast).ok, 'a real friend writing a comment')
  const wrongDay = JSON.parse(JSON.stringify(base)); wrongDay.competitions[0].day = '2026-12-05'
  ok(!readWeek(wrongDay, cast).ok, 'a day outside the week')
  const notMonday = { ...base, week: '2026-11-24' }
  ok(!readWeek(notMonday, cast).ok, 'a week that does not start on a Monday')
  const dup = JSON.parse(JSON.stringify(base)); dup.competitions[1].key = dup.competitions[0].key
  ok(!readWeek(dup, cast).ok, 'two competitions with one key')
  const orphan = JSON.parse(JSON.stringify(base)); orphan.competitions[0].groups[0].pop()
  ok(!readWeek(orphan, cast).ok, 'a player with form in no group')
  const sp = JSON.parse(JSON.stringify(base)); sp.competitions[1].set = [{ who: 'jed', hole: 5, gross: 3 }]
  ok(!readWeek(sp, cast).ok, 'a set piece for somebody not playing')
  const mp = JSON.parse(JSON.stringify(base)); mp.competitions[2].comments.push({ on: 'peggy', by: 'cj', text: 'x' })
  ok(!readWeek(mp, cast).ok, 'a comment on a card that does not exist')
  const badForm = JSON.parse(JSON.stringify(base)); badForm.competitions[0].players.jed = 'legendary'
  ok(!readWeek(badForm, cast).ok, 'a form that is not a word or a number')
  eq(weekDays('2026-11-23').length, 7, 'a week is seven days, Monday first')

  section('Steps, hashes and status')
  const w = (readWeek(base, cast) as { ok: true; week: import('../lib/testClub').WeekFile }).week
  const steps = weekSteps(w)
  eq(steps.length, 4 * 2 + 3 + 1 + (w.groups?.length ?? 0) + (w.posts?.length ?? 0) + (w.own?.length ?? 0) + (w.results?.length ?? 0) + (w.events?.length ?? 0),
    'a competition and its banter each, each casual time, the friendships, each group, and each notice, status and talk under a result (D333, D343)')
  {
    const noFriend = JSON.parse(JSON.stringify(base)); noFriend.groups = [{ key: 'grp-x', name: 'X', by: 'jed', members: ['tom'] }]
    ok(!readWeek(noFriend, cast).ok, 'a group is made with friends of its maker only (D343)')
    const wrongGroup = JSON.parse(JSON.stringify(base)); if (wrongGroup.own?.[0]) wrongGroup.own[0].group = 'grp-nowhere'
    ok(!wrongGroup.own?.[0] || !readWeek(wrongGroup, cast).ok, 'a status goes in a group its author is in')
  }
  ok((w.posts?.length ?? 0) > 0 && (w.own?.length ?? 0) > 0 && (w.results?.length ?? 0) > 0 && (w.friends?.length ?? 0) > 0, 'this week uses every new piece')

  section('The club’s own events in a week file (D364)')
  {
    ok((w.events?.length ?? 0) > 0, 'this week puts the club’s own events on its calendar')
    ok((w.events ?? []).every(e => eventDraft(e).ref === `test:${e.key}`), 'each kept under a Ref, so loading again finds it')
    const ev = (e: Record<string, unknown>) => { const b = JSON.parse(JSON.stringify(base)); b.events = [{ key: 'wk-ev', title: 'X', type: 'SOCIAL', day: '2026-11-25', ...e }]; return readWeek(b, cast) }
    ok(ev({}).ok, 'a plain social event reads')
    ok(ev({ day: '2026-12-19' }).ok, 'a dinner weeks ahead reads — an event is announced early')
    ok(!ev({ day: '2026-11-20' }).ok, 'never before the week')
    ok(!ev({ type: 'GOLF', office: true }).ok, 'a Golf event is never Office only — the Clubhouse’s own rule')
    ok(!ev({ type: 'SOCIAL', blocksSheet: true }).ok, 'only Golf or Course takes the tee sheet')
    ok(!ev({ type: 'PARTY' }).ok, 'a type the club does not have')
    ok(/action: 'event\.save'/.test(read('app/admin/test-club/social.ts')), 'put on the calendar through the Clubhouse’s own action, as the office')
  }

  section('Streams v2 in a week file (D333)')
  {
    const notOfficer = JSON.parse(JSON.stringify(base)); notOfficer.posts = [{ key: 'wk-x', by: 'gob', day: '2026-11-23', text: 'I am the club now' }]
    ok(!readWeek(notOfficer, cast).ok, 'only an Officer or Clubhouse character posts to club.stream')
    const real = JSON.parse(JSON.stringify(base)); real.own = [{ key: 'wk-y', by: 'ross', day: '2026-11-23', text: 'Hi' }]
    ok(!readWeek(real, cast).ok, 'a status by anybody but a character is refused (D314)')
    const long = JSON.parse(JSON.stringify(base)); long.own = [{ key: 'wk-z', by: 'gob', day: '2026-11-23', text: 'x'.repeat(281) }]
    ok(!readWeek(long, cast).ok, 'a status over 280')
    const self = JSON.parse(JSON.stringify(base)); self.friends = [['gob', 'gob']]
    ok(!readWeek(self, cast).ok, 'nobody is their own friend')
    const outside = JSON.parse(JSON.stringify(base)); outside.posts = [{ key: 'wk-w', by: 'cj', day: '2026-12-01', text: 'Next week' }]
    ok(!readWeek(outside, cast).ok, 'a notice on a day outside the week')
    const quiet = JSON.parse(JSON.stringify(base)); quiet.results = [{ key: 'wk-v', comments: [] }]
    ok(!readWeek(quiet, cast).ok, 'talk under a result says something')
    // Old Tom's and Pierce's remarks are answered on the same item (D313).
    for (const item of [...(w.posts ?? []), ...(w.own ?? []), ...(w.results ?? [])]) {
      const talk = item.comments ?? []
      const author = 'by' in item ? (item as { by: string }).by : null
      talk.forEach((c, i) => {
        if (c.by !== 'tom' && c.by !== 'pierce') return
        ok(talk.slice(i + 1).some(r => r.by !== c.by) || (author !== null && author !== c.by && i < talk.length - 1), `${item.key}: ${c.by}’s remark is answered`)
      })
      if (author === 'tom' || author === 'pierce') ok(talk.some(c => c.by !== author), `${item.key}: ${author}’s status is answered`)
    }
  }
  eq(JSON.stringify(weekSteps(w)), JSON.stringify(steps), 'the same steps every time')
  const changed = JSON.parse(JSON.stringify(base)); changed.competitions[0].players.jed = 'hot'
  const w2 = (readWeek(changed, cast) as { ok: true; week: import('../lib/testClub').WeekFile }).week
  ok(weekSteps(w2)[0].hash !== steps[0].hash, 'a competition changed in the file is done again')
  eq(weekSteps(w2)[1].hash, steps[1].hash, 'its banter, unchanged, is not')
  const done = new Map<string, string>()
  eq(weekStatus(steps, done, '2026-11-24').state, 'none', 'nothing loaded')
  for (const st of steps.filter(x => !x.from || x.from <= '2026-11-24')) done.set(st.id, st.hash)
  const partly = weekStatus(steps, done, '2026-11-24')
  eq([partly.state, partly.waitingFor], ['partly', '2026-11-25'], 'part loaded, waiting for Wednesday')
  for (const st of steps) done.set(st.id, st.hash)
  eq(weekStatus(steps, done, '2026-11-30').state, 'loaded', 'everything loaded')
  eq(weekStatus(steps, new Map(steps.map(x => [x.id, 'old'])), '2026-11-30').state, 'none', 'a step recorded under another hash is not done')

  section('The loader and the page')
  const wk = read('app/admin/test-club/week.ts')
  for (const fn of ['playCompetition', 'postBanter', 'bookCasual']) ok(new RegExp(`await ${fn}\\(`).test(wk), `${fn} — the same engines as the season`)
  for (const fn of ['befriend', 'postNotice', 'postOwn', 'talkOnResult']) ok(new RegExp(`await ${fn}\\(`).test(wk), `${fn} — Streams v2's pieces in the week (D333)`)
  {
    const social = read('app/admin/test-club/social.ts')
    ok(/action: 'post\.club'/.test(social) && /action: 'status\.post'/.test(social) && /action: 'request'/.test(social) && /action: 'respond'/.test(social) && /action: 'comment'/.test(social),
      '…each through the feed’s own route, as the character')
    ok(!/from\('feed_items'\)\.insert|from\('friendships'\)\.(insert|upsert)/.test(social), '…never written straight into the tables')
    ok(/rebump\(/.test(read('app/admin/test-club/banter.ts')) && /stampItems\(/.test(read('app/admin/test-club/play.ts')) && /stampItems\(/.test(read('app/admin/test-club/matchplay.ts')),
      'backdated items carry their last activity too (D329)')
  }
  ok(/recorded\.get\(id\) === steps\.get\(id\)!\.hash/.test(wk), 'a step is skipped only when recorded against the same hash')
  ok(/if \(r\.complete\) await record/.test(wk), 'a competition is recorded only once it is complete — certified this evening, not before')
  ok(/c\.day < today/.test(wk), 'a casual day gone by is done with, never waited for')
  const act = read('app/admin/test-club/actions.ts')
  ok(/isTest|only a test club loads a week/i.test(act) && act.indexOf('readWeek(raw') < act.indexOf('await loadWeek('), 'a week is read and checked whole before anything is loaded')
  const play = read('app/admin/test-club/play.ts')
  ok(/ctx\.today && spec\.day > ctx\.today/.test(play), 'a day still to come is made and booked, not played')
  ok(/notFuture\(at\(spec\.day, '10:00', 6\)\)/.test(play), 'its clock never runs ahead of now')
  ok(/\.neq\('kind', 'comment'\)/.test(play), 'dating the feed never flattens a comment’s own time')
  ok(/adopt\?: \{ name: string; day: string \}/.test(play), 'a competition the club already has that day by that name is resolved, never doubled')
  const page = read('app/admin/test-club/page.tsx')
  ok(/Object\.keys\(WEEKS\)/.test(page) && /weekStatus\(/.test(page), 'the page lists the week files with their status')
  ok(/loadWeekAction\(club\.id, week\)/.test(read('app/admin/test-club/TestClubPanel.tsx')), 'Load week presses on until done')
}

async function main() {
  guardTests()
  castTests()
  seedWiringTests()
  cardTests()
  banterTests()
  matchPlayTests()
  weekTests()
  ruleTests()
  await wipeTests()
  wiringTests()
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(failures.map(f => `  ✗ ${f}`).join('\n')); process.exit(1) }
}
main()
