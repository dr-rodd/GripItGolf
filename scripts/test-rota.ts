/**
 * The rota at /rota. Run with: npm run test:rota
 *
 * The reader, the feed, the pages and who may open what, on invented people
 * and a stand-in store. The real workbook's totals are checked on a computer
 * that has it: npm run rota:check.
 */

import fs from 'fs'
import path from 'path'
import { act, adminCards, adminGet, feed, manifest, personal, signIn, upload, type RotaDeps, type RotaStore } from '../lib/rota/server'
import { buildFeed } from '../lib/rota/ical'
import { parseRota } from '../lib/rota/parse'
import { addDays, callRuns, groupMessage, leaveFinder, leaveRuns, rotaChanges, rotaWarnings, type Rota } from '../lib/rota/rota'
import { WorkbookError, readFirstSheet } from '../lib/rota/xlsx'
import { ISSUED_TO, NAMES, cellOf, grid, rowOf, workbook, zip, type Grid } from './fixtures/rota'

let passed = 0, failed = 0
function ok(cond: boolean, label: string) { if (cond) passed++; else { failed++; console.log(`  FAIL  ${label}`) } }
function eq(got: unknown, want: unknown, label: string) {
  const g = JSON.stringify(got), w = JSON.stringify(want)
  if (g === w) passed++; else { failed++; console.log(`  FAIL  ${label}\n        got  ${g}\n        want ${w}`) }
}
const section = (n: string) => console.log(`\n${n}`)

const parse = (g: Grid, opts = {}) => parseRota(readFirstSheet(workbook(g, opts)), NAMES)
const rotaOf = (g: Grid): Rota => { const p = parse(g); if (!p.ok) throw new Error(p.problems.slice(0, 5).join('\n')); return p.rota }
const refused = (g: Grid, opts = {}) => { const p = parse(g, opts); return p.ok ? [] : p.problems }
const set = (g: Grid, ...changes: [string, string, string][]) => { for (const [who, date, v] of changes) g.set(cellOf(who, date), v); return g }
/** Gives a night to somebody else. */
const swap = (g: Grid, date: string, to: string) => { for (const n of NAMES) if (g.get(cellOf(n, date)) === 'ON CALL') g.delete(cellOf(n, date)); return set(g, [to, date, 'ON CALL']) }

interface Ev { uid: string; start: string; end: string; summary: string; desc: string; transp: string }
function events(ics: string): Ev[] {
  const flat = ics.replace(/\r\n /g, '')
  return flat.split('BEGIN:VEVENT').slice(1).map(b => {
    const get = (k: string) => new RegExp(`^${k}[^:\\r\\n]*:(.*)$`, 'm').exec(b)?.[1].trim() ?? ''
    return { uid: get('UID'), start: get('DTSTART'), end: get('DTEND'), summary: get('SUMMARY'), desc: get('DESCRIPTION'), transp: get('TRANSP') }
  })
}

// ─── The reader ────────────────────────────────────────────────

section('The workbook is read')
{
  const r = rotaOf(grid())
  eq([r.days.length, r.fortnights.length, r.days[0].date, r.days[363].date], [364, 26, '2026-07-13', '2027-07-11'], '364 days and 26 fortnights, 13 July 2026 to 11 July 2027')
  eq(r.issuedTo, ISSUED_TO, 'the last issued date is the last ON CALL')
  eq(r.days.filter(d => d.date > ISSUED_TO && d.cells.includes('call')).length, 0, 'nobody is on call after it')
  eq(r.days.filter(d => d.holiday).length, 10, 'the bank holidays are found, straight apostrophes included')

  const g = grid(); g.set(`C${rowOf('2026-07-14')}`, 46217); g.set(`C${rowOf('2026-07-15')}`, '15 July 2026'); g.set(`B${rowOf('2026-07-15')}`, 'Wednesday')
  ok(parse(g).ok, 'a real Excel date and a date with its year both agree')
  g.set(`D${rowOf('2026-07-15')}`, 'Journal club')
  eq(rotaOf(g).days[2].holiday, null, 'any other flag is a note and is not kept')
}

section('Sickness is never kept')
{
  const g = set(grid(), ['Ada', '2027-05-04', 'Sick'], ['Bram', '2027-05-04', 'Other'], ['Cleo', '2027-05-04', 'Off-call req'], ['Dov', '2027-05-04', 'BH'])
  const r = rotaOf(g)
  eq(r.days.find(d => d.date === '2027-05-04')!.cells.slice(0, 4), ['away', 'away', '', ''], 'Sick and Other are both only away; Off-call req and BH are dropped')
  ok(!/sick|other|off-call/i.test(JSON.stringify(r)), '  …and the stored rota says none of the three words')
}

section('A rota that is wrong cannot be published, and says where')
{
  const has = (problems: string[], ...bits: string[]) => problems.some(p => bits.every(b => p.includes(b)))
  const g1 = grid(); g1.set('A1', '🔧 WORKING MASTER 2026')
  ok(has(refused(g1), 'working master'), 'the working master')
  ok(has(refused(grid(), { sheet: 'Summary' }), 'first sheet'), 'another first sheet')
  const g2 = grid(); g2.set('F2', 'Zed')
  ok(has(refused(g2), 'F2', 'Bram', 'Zed'), 'a name that is not the one expected')
  const g3 = grid(); for (const n of NAMES) g3.delete(cellOf(n, '2027-02-10'))
  ok(has(refused(g3), 'Wed 10 Feb 2027', 'nobody is on call'), 'a night with nobody')
  const g4 = grid(); const free = NAMES.find(n => g4.get(cellOf(n, '2027-02-10')) !== 'ON CALL')!
  ok(has(refused(set(g4, [free, '2027-02-10', 'ON CALL'])), 'Wed 10 Feb 2027', free), 'a night with two people')
  const g5 = grid(); g5.set(`B${rowOf('2027-03-30')}`, 'Mon')
  ok(has(refused(g5), 'Tue 30 Mar 2027', 'not Tuesday'), 'a wrong weekday')
  const g6 = grid(); g6.set(`C${rowOf('2027-03-30')}`, '31 Mar')
  ok(has(refused(g6), 'Tue 30 Mar 2027', '31 Mar'), 'a wrong date')
  const g7 = grid(); g7.set(`C${rowOf('2027-03-30')}`, '30 Mar 2026')
  ok(has(refused(g7), 'Tue 30 Mar 2027'), 'a wrong year')
  ok(has(refused(set(grid(), ['Gita', '2027-05-05', 'al'])), 'Wed 5 May 2027', 'Gita', '“al”'), 'an entry the rota does not use')
  ok(has(refused(set(grid(), ['Gita', '2027-05-05', 'constructor'])), 'constructor'), '  …nor a word JavaScript knows')
  const g8 = grid(); g8.set(`E${rowOf('2026-07-13') - 1}`, 'Clinic')
  ok(has(refused(g8), 'Mon 13 Jul 2026', 'Clinic appears 2 times') && has(refused(g8), 'Ward/CCU appears for nobody'), 'a role twice and one missing')
  const g9 = grid(); g9.set(cellOf('Ada', '2027-05-05'), { formula: 'A1' })
  ok(has(refused(g9), 'formula with no saved result'), 'a formula Excel never saved a value for')
}

section('The file is not trusted')
{
  const refuses = (b: Buffer, word: string, label: string) => {
    try { readFirstSheet(b); ok(false, label) } catch (e) { ok(e instanceof WorkbookError && e.message.includes(word), `${label} (${e instanceof Error ? e.message : e})`) }
  }
  refuses(Buffer.from('not a workbook at all, only some text'), '.xlsx', 'a file that is not a workbook')
  refuses(workbook(grid(), { types: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml' }), 'macros', 'a workbook with macros')
  refuses(zip({ 'a.txt': 'hello' }), '.xlsx', 'another kind of zip')
  refuses(Buffer.alloc(4 * 1024 * 1024), 'too big', 'a file over the limit')
  refuses(zip({ '[Content_Types].xml': ' '.repeat(40 * 1024 * 1024) }), 'too big', 'a small file that unpacks to a huge one')
  refuses(workbook(grid()).subarray(0, 9000), '.xlsx', 'half a file')
  const broken = workbook(grid()); broken.fill(0xff, broken.length - 400, broken.length - 300)
  refuses(broken, '', 'a damaged directory')
}

// ─── Calls, leave, warnings ────────────────────────────────────

section('Calls and leave')
{
  // The week of 15 February 2027, a whole weekend for one person.
  const g = grid(); for (const d of ['2027-02-19', '2027-02-20', '2027-02-21']) swap(g, d, 'Dov')
  const r = rotaOf(g), dov = NAMES.indexOf('Dov')
  const w = callRuns(r, dov).filter(c => c.start >= '2027-02-19' && c.start <= '2027-02-21')
  eq(w.map(c => [c.start, c.end]), [['2027-02-19', '2027-02-21']], 'Friday to Sunday is one call')
  const split = rotaOf(swap(g, '2027-02-20', 'Ada'))
  eq(callRuns(split, dov).filter(c => c.start >= '2027-02-19' && c.start <= '2027-02-21').map(c => [c.start, c.end]),
    [['2027-02-19', '2027-02-19'], ['2027-02-21', '2027-02-21']], '  …and a day each once Saturday is somebody else’s')

  const l = rotaOf(set(grid(), ['Iris', '2027-05-10', 'AL'], ['Iris', '2027-05-11', 'AL'], ['Iris', '2027-05-12', 'EL'], ['Iris', '2027-05-13', 'AL (req)'], ['Iris', '2027-05-17', 'AL']))
  eq(leaveRuns(l, 8).map(x => [x.start, x.end, x.kind]),
    [['2027-05-10', '2027-05-11', 'al'], ['2027-05-12', '2027-05-12', 'el'], ['2027-05-13', '2027-05-13', 'al_req'], ['2027-05-17', '2027-05-17', 'al']], 'consecutive days of one kind are one run')
}

section('The leave finder')
{
  const r = rotaOf(set(grid(), ['Ada', '2027-04-20', 'AL (req)'], ['Ada', '2027-04-21', 'AL'], ['Bram', '2027-04-21', 'Sick'], ['Cleo', '2027-04-21', 'EL (req)']))
  const days = leaveFinder(r, 0, '2027-01-04')
  eq(days[0].date, '2027-04-19', 'it starts the day after the last issued call')
  ok(days.every(d => !['Sat', 'Sun'].includes(new Date(`${d.date}T12:00:00Z`).toUTCString().slice(0, 3))), 'weekdays only')
  eq(days.slice(0, 3).map(d => [d.room, d.away]), [['open', 0], ['tight', 1], ['full', 3]], 'open, tight and full')
  const roles = r.fortnights.filter(f => ['Ward/CCU', 'Cath Lab'].includes(f.roles[0]) && f.start > ISSUED_TO).map(f => f.start)
  ok(roles.length > 0 && days.every(d => !!d.warning === roles.some(s => d.date >= s && d.date < addDays(s, 14))), 'a warning on exactly the Ward/CCU and Cath Lab days')
  eq(leaveFinder(r, 0, '2027-06-01')[0].date, '2027-06-01', 'never a day already gone')
}

section('Warnings')
{
  const g = grid()
  for (const d of ['2027-03-01', '2027-03-03', '2027-03-05', '2027-03-06', '2027-03-07']) swap(g, d, 'Hugo')
  set(g, ['Hugo', '2027-03-08', 'AL'])
  const w = rotaWarnings(rotaOf(g), '2027-01-04').filter(x => x.startsWith('Hugo') && /Mar/.test(x))
  ok(w.some(x => x.includes('Mon 1 Mar') && x.includes('Wed 3 Mar') && x.includes('one clear night')), 'one clear night between calls')
  ok(!w.some(x => x.includes('Fri 5 Mar and Sat 6 Mar')), 'a weekend is one call, not three')
  ok(w.some(x => x.includes('Sun 7 Mar') && x.includes('annual leave')), 'on call the day before leave')
  eq(rotaWarnings(rotaOf(g), '2027-04-01').filter(x => /Mar/.test(x)).length, 0, 'nothing about dates gone by')
}

section('What changed')
{
  const before = rotaOf(grid())
  const was = NAMES[before.days.find(d => d.date === '2027-02-19')!.cells.indexOf('call')]
  const to = NAMES.find(n => n !== was)!
  const after = rotaOf(set(swap(grid(), '2027-02-19', to), ['Iris', '2027-05-10', 'Sick'], ['Iris', '2027-05-11', 'Sick'], ['Gita', '2027-05-10', 'AL']))
  const text = rotaChanges(before, after).map(c => c.text)
  ok(text.includes(`Fri 19 Feb: ${was} → ${to}`), 'a swap reads "Fri 19 Feb: Old → New"')
  ok(text.includes('Mon 10 May to Tue 11 May: Iris now away'), 'the same change on days together is one line')
  ok(text.includes('Mon 10 May: Gita now on annual leave'), 'the admin sees the kind of leave')
  const msg = groupMessage(before, after, '2027-01-04')
  ok(msg.includes('Gita now away') && !/annual|education|sick/i.test(msg), '  …and the group’s message never does')
  ok(!groupMessage(before, after, '2027-03-01').includes('19 Feb'), '  …nor lists a date gone by')
  eq(rotaChanges(before, before), [], 'no change, no lines')
}

// ─── The feed ──────────────────────────────────────────────────

const AT = new Date('2027-01-04T10:00:00Z')

section('The calendar feed')
{
  const g = set(grid(), ['Ada', '2027-05-10', 'AL'], ['Ada', '2027-05-11', 'AL'], ['Ada', '2027-05-12', 'EL (req)'], ['Ada', '2027-05-14', 'Sick'], ['Ada', '2027-05-17', 'Off-call req'], ['Bram', '2027-05-18', 'AL'])
  for (const d of ['2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29']) swap(g, d, 'Ada')
  g.set(`N${rowOf('2027-03-27')}`, 'QQ')
  const r = rotaOf(g), ics = buildFeed(r, 0, AT), ev = events(ics)

  ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ics.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(ics), 'CRLF line endings')
  ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75), 'no line over 75 octets')
  ok(!ics.includes('�'), '  …and no character split by a fold')
  ok(!/DTSTART:|T\d{6}Z?.*DTEND|TZID|VALARM/.test(ics.replace(/^(DTSTAMP|LAST-MODIFIED).*$/gm, '')), 'plain dates only, and no alarms')
  eq((ics.match(/^DTSTAMP:20270104T100000Z/gm) ?? []).length, ev.length, 'a DTSTAMP on every event')
  eq(new Set(ev.map(e => e.uid)).size, ev.length, 'every UID once')
  for (const p of ['X-WR-CALNAME:', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H']) ok(ics.includes(p), p)

  const calls = ev.filter(e => e.summary === '📞 On call')
  ok(calls.some(e => e.start === '20270326' && e.end === '20270329'), 'a weekend over the clock change is three days, its end the day after')
  ok(calls.some(e => e.start === '20270329' && e.end === '20270330'), '  …and the Monday after is its own day')
  ok(calls.some(e => e.start === '20270326' && e.desc === 'Consultant: Fri ZZ\\, Sat QQ\\, Sun ZZ'), 'the consultants in the description, a comma escaped')
  eq(calls.reduce((n, e) => n + (Date.parse(iso(e.end)) - Date.parse(iso(e.start))) / 86_400_000, 0), r.days.filter(d => d.cells[0] === 'call').length, 'every night once, and only Ada’s')
  eq(ev.filter(e => /leave|Away/.test(e.summary)).map(e => [e.summary, e.start, e.end]),
    [['Annual leave', '20270510', '20270512'], ['Education leave (requested)', '20270512', '20270513'], ['Away', '20270514', '20270515']], 'only Ada’s leave, sickness as Away, no off-call request')
  ok(!NAMES.some(n => ics.includes(n)) && !/sick/i.test(ics), 'nobody is named in it')
  const roles = ev.filter(e => e.uid.startsWith('role-'))
  eq([roles.length, roles[0].start, roles[0].end, roles[0].transp], [26, '20260713', '20260727', 'TRANSPARENT'], 'a role a fortnight, free time')
  eq(roles.filter(e => e.summary.endsWith('(provisional)')).map(e => e.start)[0], '20270419', 'provisional from the first fortnight past the issued calls')
  ok(ev.filter(e => e.uid.startsWith('holiday-')).length === 10 && ev.filter(e => e.uid.startsWith('holiday-')).every(e => e.transp === 'TRANSPARENT'), 'bank holidays, free time')

  const longer = rotaOf(set(new Map(g), ['Ada', '2027-05-12', 'AL']))
  const then = events(buildFeed(longer, 0, new Date('2027-01-05T10:00:00Z')))
  const leave = then.filter(e => e.summary === 'Annual leave')
  eq(leave.length, 1, 'leave made longer is one event, not two')
  eq([leave[0].uid, leave[0].end], [ev.find(e => e.summary === 'Annual leave')!.uid, '20270513'], '  …the same event, ending later')
  eq(buildFeed(r, 0, AT), ics, 'the same rota is the same feed, byte for byte')
}
function iso(d: string) { return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T00:00:00Z` }

// ─── Who may open what ─────────────────────────────────────────

function standIn() {
  const versions = new Map<string, { rota: Rota; publishedAt: string | null }>()
  const links = new Map<string, string>()
  let state: { live: string; previous: string | null; since: string } | null = null
  const store: RotaStore = {
    async live() { return state && { id: state.live, previousId: state.previous, since: state.since, rota: versions.get(state.live)!.rota } },
    async version(id) { const v = versions.get(id); return v ? { rota: v.rota, published: !!v.publishedAt } : null },
    async versions() { return [...versions].filter(([, v]) => v.publishedAt).map(([id, v]) => ({ id, publishedAt: v.publishedAt!, issuedTo: v.rota.issuedTo })) },
    async saveDraft(rota) { const id = `v${versions.size + 1}`; versions.set(id, { rota, publishedAt: null }); return id },
    async goLive(id, base, now) {
      if ((state?.live ?? null) !== base) return false
      state = { live: id, previous: state?.live ?? null, since: now.toISOString() }
      versions.get(id)!.publishedAt ??= now.toISOString()
      return true
    },
    async nameByToken(t) { return [...links].find(([, v]) => v === t)?.[0] ?? null },
    async links() { return new Map(links) },
    async addLinks(rows) { for (const r of rows) if (!links.has(r.name)) links.set(r.name, r.token) },
    async setLink(name, token) { links.set(name, token) },
    async deleteAll() { links.clear(); versions.clear(); state = null },
  }
  return { store, versions, links }
}

const ENV = { ROTA_ADMINS: 'boss@example.com, second@example.com', ROTA_NAMES: NAMES.join(', '), ROTA_SECRET: 'x'.repeat(40) }
const HOST = 'https://greendot.live'

async function access() {
  const { store, versions, links } = standIn()
  const emails: Record<string, string> = { u1: 'Boss@example.com', u2: 'stranger@example.com' }
  const deps: RotaDeps = {
    store, env: ENV, origin: HOST, secure: true, now: AT,
    async signIn(identifier, password) { return password !== 'right' ? { error: 'Wrong.', status: 401 } : { userId: identifier === 'boss' ? 'u1' : 'u2' } },
    async emailOf(id) { return emails[id] ?? null },
  }
  const post = (at: string, body: FormData, cookie = '', headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
    new Request(`${HOST}${at}`, { method: 'POST', body, headers: { cookie, ...headers } })
  const get = (at: string, cookie = '', headers: Record<string, string> = {}) => new Request(`${HOST}${at}`, { headers: { cookie, ...headers } })
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }
  const file = (g: Grid, name = 'rota.xlsx') => { const f = new FormData(); f.set('file', new File([new Uint8Array(workbook(g))], name)); return f }
  const login = async (who: string, d = deps) => signIn(post('/rota/admin/session', form({ identifier: who, password: 'right' })), d, '1.2.3.4')
  const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]

  section('Only the two admins may upload, publish or see a link')
  const bossIn = await login('boss'), boss = cookieOf(bossIn)
  eq(bossIn.status, 303, 'an account on the list is let in')
  const attrs = bossIn.headers.get('set-cookie') ?? ''
  ok(/HttpOnly/.test(attrs) && /Secure/.test(attrs) && /Path=\/rota\/admin/.test(attrs) && /SameSite=Lax/.test(attrs), '  …on a cookie for the rota admin alone')
  const out = await login('stranger')
  eq([out.status, out.headers.get('set-cookie')], [403, null], 'an account that is not gets no cookie')
  eq((await signIn(post('/rota/admin/session', form({ identifier: 'boss', password: 'wrong' })), deps, '')).status, 401, 'nor a wrong password')

  const up = await upload(post('/rota/admin/upload', file(grid()), boss), deps)
  const draft = new URL(up.headers.get('location') ?? '', HOST).searchParams.get('draft') ?? ''
  eq([up.status, draft], [303, 'v1'], 'an upload becomes a draft')
  eq(await store.live(), null, '  …and nothing is live')
  eq((await act(post('/rota/admin/act', form({ do: 'publish', version: draft, base: '' }), boss), deps)).status, 303, 'published')
  eq([(await store.live())?.id, links.size], ['v1', 9], '  …live, with a link each')
  const ada = links.get('Ada')!
  ok([...links.values()].every(t => /^[0-9a-f]{40}$/.test(t)) && new Set(links.values()).size === 9, '160 random bits a link')

  const forged = boss.slice(0, -2) + (boss.endsWith('A') ? 'BB' : 'AA')
  const later: RotaDeps = { ...deps, now: new Date(AT.getTime() + 13 * 3_600_000) }
  const offList: RotaDeps = { ...deps, env: { ...ENV, ROTA_ADMINS: 'second@example.com' } }
  const snapshot = () => JSON.stringify([[...versions.keys()], [...links], versions.size])
  const before = snapshot()
  for (const [label, cookie, d] of [['nobody signed in', '', deps], ['a forged cookie', forged, deps], ['a session 12 hours old', boss, later], ['somebody taken off the list', boss, offList]] as const) {
    const answers = [
      await adminGet(get('/rota/admin', cookie), d), await adminGet(get('/rota/admin?draft=v1', cookie), d), await adminCards(get('/rota/admin/cards', cookie), d),
      await upload(post('/rota/admin/upload', file(grid()), cookie), d),
      ...await Promise.all(['publish', 'rollback', 'reset', 'delete-all'].map(x => act(post('/rota/admin/act', form({ do: x, version: 'v1', name: 'Ada', sure: 'DELETE' }), cookie), d))),
    ]
    ok(answers.every(a => a.status === 401), `${label}: every admin address refuses`)
    const bodies = await Promise.all(answers.map(a => a.text()))
    ok(!bodies.some(b => [...links.values()].some(t => b.includes(t))), '  …and shows no link')
  }
  eq(snapshot(), before, '  …and nothing changed')
  eq((await act(post('/rota/admin/act', form({ do: 'delete-all', sure: 'DELETE' }), boss, { 'sec-fetch-site': 'cross-site' }), deps)).status, 403, 'a form on another site is refused')
  eq((await act(post('/rota/admin/act', form({ do: 'delete-all', sure: 'DELETE' }), boss, {}), deps)).status, 403, '  …and one that does not say where it came from')
  eq((await adminGet(get('/rota/admin', boss), { ...deps, env: { ...ENV, ROTA_SECRET: 'short' } })).status, 503, 'without its settings the admin is shut')

  const home = await (await adminGet(get('/rota/admin', boss), deps)).text()
  ok([...links.values()].every(t => home.includes(`${HOST}/rota/p/${t}`)) && (home.match(/<svg/g) ?? []).length === 9, 'the admin sees every link and its QR code')
  const cards = await (await adminCards(get('/rota/admin/cards', boss), deps)).text()
  eq((cards.match(/class="qrcard"/g) ?? []).length, 9, 'a card each to print')

  section('Bad uploads')
  const bad = async (f: FormData) => { const r = await upload(post('/rota/admin/upload', f, boss), deps); return [r.status, await r.text()] as const }
  const master = grid(); master.set('A1', 'WORKING MASTER')
  const [s1, t1] = await bad(file(master))
  ok(s1 === 422 && t1.includes('working master'), 'the working master is refused')
  eq((await bad(file(grid(), 'rota.xlsm')))[0], 422, 'a file that is not .xlsx is refused')
  const nasty = set(grid(), ['Ada', '2027-05-05', '<script>alert(1)</script>'])
  ok(!(await bad(file(nasty)))[1].includes('<script>alert'), 'text from the workbook is never printed as HTML')
  eq(versions.size, 1, '  …and none of them is kept')

  section('A registrar’s page and feed')
  const page = await personal(get(`/rota/p/${ada}`, '', { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)' }), deps, ada)
  const text = await page.text()
  eq(page.status, 200, 'her link opens without signing in')
  const order = ['On call tonight', 'My next call', 'My role this fortnight', 'My upcoming calls and leave', 'Whole team', 'Leave finder', 'Add to my calendar', 'Rota updated on 4 January 2027']
  const places = order.map(h => text.indexOf(h))
  ok(places.every((p, i) => p > 0 && (i === 0 || p > places[i - 1])), 'everything asked for, in order')
  ok(text.includes(`href="webcal://greendot.live/rota/c/${ada}.ics"`) && text.includes(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(`webcal://greendot.live/rota/c/${ada}.ics`)}`), 'the iPhone and Google links')
  ok([...links].every(([n, t]) => n === 'Ada' || !text.includes(t)), 'nobody else’s link is on it')
  ok(!/<(script|link|img|iframe)[^>]+(src|href)="(https?:)?\/\//.test(text), 'nothing is loaded from another site')
  ok(!/Green Dot|greendot\.|fontshare/i.test(text.replaceAll('greendot.live/rota/', '').replaceAll(encodeURIComponent('greendot.live/rota/'), '')), 'and nothing of Green Dot’s is on it')
  const m = await (await manifest(deps, ada)).json() as Record<string, string>
  eq([m.name, m.start_url, m.scope], ['Cardio Rota', `/rota/p/${ada}`, `/rota/p/${ada}`], 'the home-screen icon opens her own page')

  const f1 = await feed(get(`/rota/c/${ada}.ics`), deps, `${ada}.ics`)
  eq([f1.status, f1.headers.get('content-type'), !!f1.headers.get('last-modified')], [200, 'text/calendar; charset=utf-8', true], 'the feed answers without signing in')
  const tag = f1.headers.get('etag')!
  eq((await feed(get('/x', '', { 'if-none-match': `W/${tag}` }), deps, `${ada}.ics`)).status, 304, 'unchanged, it says so')
  const first = events(await f1.text())

  section('Publishing a change')
  const night = first.find(e => e.summary === '📞 On call' && e.start > '20270201')!
  const day = `${night.start.slice(0, 4)}-${night.start.slice(4, 6)}-${night.start.slice(6)}`
  const changed = grid(); changed.set(`N${rowOf(day)}`, 'NEW')
  await upload(post('/rota/admin/upload', file(changed), boss), deps)
  const stale = await act(post('/rota/admin/act', form({ do: 'publish', version: 'v2', base: 'somebody-elses' }), boss), deps)
  ok((stale.headers.get('location') ?? '').includes('stale=1') && (await store.live())?.id === 'v1', 'a draft checked against an older version is not published')
  const next: RotaDeps = { ...deps, now: new Date('2027-01-04T15:00:00Z') }
  await act(post('/rota/admin/act', form({ do: 'publish', version: 'v2', base: 'v1' }), boss), next)
  eq(links.get('Ada'), ada, 'her link is the same after publishing')
  const f2 = await feed(get('/x', '', { 'if-none-match': tag }), deps, `${ada}.ics`)
  eq(f2.status, 200, 'the feed has changed')
  const second = events(await f2.text())
  const same = second.filter(e => e.uid === night.uid)
  ok(same.length === 1 && same[0].desc.includes('NEW') && second.length === first.length, 'the same event is updated, with no duplicate')
  await act(post('/rota/admin/act', form({ do: 'rollback', version: 'v1', base: 'v2' }), boss), next)
  eq((await store.live())?.id, 'v1', 'one tap goes back')

  section('Links that do not work')
  await act(post('/rota/admin/act', form({ do: 'reset', name: 'Ada' }), boss), deps)
  const fresh = links.get('Ada')!
  ok(fresh !== ada, 'a reset link is a new one')
  for (const [label, t] of [['a reset link', ada], ['a made-up one', 'f'.repeat(40)], ['nonsense', '../admin'], ['an empty one', '']]) {
    const answers = [await personal(get('/x'), deps, t), await feed(get('/x'), deps, `${t}.ics`), await manifest(deps, t)]
    eq(answers.map(a => a.status), [404, 404, 404], `${label} is a 404`)
  }
  eq((await personal(get('/x'), deps, fresh)).status, 200, 'the new one works')
  eq((await feed(get('/x'), deps, fresh)).status, 404, 'a feed needs its .ics')

  section('Every answer keeps itself to itself')
  for (const r of [page, f1, up, await manifest(deps, fresh), await personal(get('/x'), deps, 'no'), await adminGet(get('/rota/admin'), deps)]) {
    ok(r.headers.get('x-robots-tag') === 'noindex, nofollow' && r.headers.get('referrer-policy') === 'no-referrer', `${r.status}: noindex and no-referrer`)
  }
  eq((await act(post('/rota/admin/act', form({ do: 'delete-all', sure: 'delete' }), boss), deps)).status, 400, 'deleting everything needs the word typed')
  ok(links.size === 9, '  …or nothing goes')
  await act(post('/rota/admin/act', form({ do: 'delete-all', sure: 'DELETE' }), boss), deps)
  eq([versions.size, links.size, (await personal(get('/x'), deps, fresh)).status], [0, 0, 404], 'then everything goes')
}

section('Apart from Green Dot')
{
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.name === 'node_modules' || e.name.startsWith('.') ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [])
  const own = (f: string) => f.startsWith('app/rota/') || f.startsWith('lib/rota/')
  const naming = [...files('app'), ...files('lib')].filter(f => !own(f) && /['"`/]rota(\/|['"`])/.test(fs.readFileSync(f, 'utf8')))
  eq(naming, [], 'no other page or file links to /rota')
  ok(files('app/rota').every(f => f.endsWith('route.ts')), 'every address is a plain route, so the site’s layout never wraps one')
}

access().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}).catch(e => { console.error(e); process.exit(1) })
