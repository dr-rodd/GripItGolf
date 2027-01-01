// The rota's rules — the only copy. Pure: no I/O, no clock of its own.
//
// Dates are plain "YYYY-MM-DD" strings from end to end. They are stepped by
// whole days on the calendar and never turned into an instant in anybody's
// time zone, so a clock change cannot move one.
//
// This repository is public: no registrar is named in it. The names come
// from ROTA_NAMES and the workbook's own header row.

/** The first day row of the workbook, a Monday. Next year's rota changes this line. */
export const ROTA_START = '2026-07-13'
export const ROTA_DAYS = 364
export const FORTNIGHT_DAYS = 14
export const REGISTRARS = 9

export const ROLES = [
  'Ward/CCU', 'Clinic', 'Cover', 'Consults/DCCV', 'TOE/TTE', 'Imaging/Report', 'Cath Lab', 'HSU/Rehab', 'ED',
] as const

/** Weekdays in these roles are where leave is hardest to cover. */
export const HARD_TO_LEAVE: readonly string[] = ['Ward/CCU', 'Cath Lab']

export const BANK_HOLIDAYS = [
  'Aug BH', 'BANK HOLIDAY', 'Oct BH', 'Christmas', 'Christmas BH', 'St Stephen’s', 'New Year', 'St Brigid’s',
  'St Patrick’s', 'Easter Mon', 'May BH', 'June BH',
] as const

/**
 * What is kept of a cell. **Sickness is never kept**: `Sick` and `Other`
 * both become `away` as the workbook is read, so nothing stored, published
 * or compared afterwards can tell them apart. `Off-call req` and `BH` are
 * dropped altogether.
 */
export type Cell = '' | 'call' | 'al' | 'al_req' | 'el' | 'el_req' | 'away'

export interface RotaDay { date: string; holiday: string | null; consultant: string; cells: Cell[] }
export interface Fortnight { start: string; roles: string[] }
export interface Rota {
  v: 1
  names: string[]
  /** The last day with somebody on call. */
  issuedTo: string
  days: RotaDay[]
  fortnights: Fortnight[]
}

// ─── Dates ─────────────────────────────────────────────────────

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const DAY_MS = 86_400_000
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS

export const addDays = (d: string, n: number): string => new Date((dayNo(d) + n) * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string): number => dayNo(b) - dayNo(a)
export const weekdayOf = (d: string): number => (((dayNo(d) + 4) % 7) + 7) % 7
export const isWeekend = (d: string): boolean => [0, 6].includes(weekdayOf(d))

/** "Fri 19 Feb", with the year when asked. */
export function shortDate(d: string, year = false): string {
  const [y, m, day] = d.split('-').map(Number)
  return `${WEEKDAYS[weekdayOf(d)].slice(0, 3)} ${day} ${MONTHS[m - 1].slice(0, 3)}${year ? ` ${y}` : ''}`
}
/** "18 April 2027" */
export function longDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  return `${day} ${MONTHS[m - 1]} ${y}`
}
export const monthTitle = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
/** "Fri 19 Feb", or "Fri 19 Feb to Sun 21 Feb". */
export const dateRange = (a: string, b: string): string => (a === b ? shortDate(a) : `${shortDate(a)} to ${shortDate(b)}`)

// ─── One person's rota ─────────────────────────────────────────

export const CELL_LABEL: Record<Exclude<Cell, ''>, string> = {
  call: 'On call',
  al: 'Annual leave', al_req: 'Annual leave (requested)',
  el: 'Education leave', el_req: 'Education leave (requested)',
  away: 'Away',
}

/** Off work that day. Every kind counts, or what is missing from the count would say who is sick. */
export const isAway = (c: Cell): boolean => c !== '' && c !== 'call'

export interface Run { start: string; end: string; kind: Exclude<Cell, ''>; consultants: string[] }

/** Somebody's nights on call: Friday to Sunday as one when all three are theirs, otherwise one a day. */
export function callRuns(r: Rota, who: number): Run[] {
  const out: Run[] = []
  const on = (i: number) => r.days[i]?.cells[who] === 'call'
  for (let i = 0; i < r.days.length; i++) {
    if (!on(i)) continue
    const whole = weekdayOf(r.days[i].date) === 5 && on(i + 1) && on(i + 2)
    const len = whole ? 3 : 1
    const days = r.days.slice(i, i + len)
    out.push({
      start: days[0].date, end: days[len - 1].date, kind: 'call',
      consultants: days.map(d => d.consultant),
    })
    i += len - 1
  }
  return out
}

/** Somebody's leave, consecutive days of one kind together. */
export function leaveRuns(r: Rota, who: number): Run[] {
  const out: Run[] = []
  r.days.forEach((d, i) => {
    const c = d.cells[who]
    if (!isAway(c)) return
    const last = out[out.length - 1]
    if (last && last.kind === c && r.days[i - 1]?.date === last.end) last.end = d.date
    else out.push({ start: d.date, end: d.date, kind: c as Run['kind'], consultants: [] })
  })
  return out
}

/** A run's consultants in words: one set of initials, or a day each when they differ. */
export function consultantLine(run: Run): string {
  const known = run.consultants.filter(Boolean)
  if (known.length === 0) return ''
  if (new Set(run.consultants).size === 1) return known[0]
  return run.consultants.map((c, i) => `${shortDate(addDays(run.start, i)).slice(0, 3)} ${c || 'not given'}`).join(', ')
}

export const fortnightEnd = (f: Fortnight): string => addDays(f.start, FORTNIGHT_DAYS - 1)
export const fortnightOn = (r: Rota, date: string): Fortnight | null =>
  r.fortnights.find(f => f.start <= date && date <= fortnightEnd(f)) ?? null
/** A fortnight that starts after the issued on-call dates may still change. */
export const isProvisional = (r: Rota, f: Fortnight): boolean => f.start > r.issuedTo

// ─── The leave finder ──────────────────────────────────────────

export type Room = 'open' | 'tight' | 'full'
export const roomFor = (away: number): Room => (away === 0 ? 'open' : away <= 2 ? 'tight' : 'full')

export interface LeaveDay { date: string; away: number; room: Room; holiday: string | null; warning: string | null }

/** Every weekday after the issued dates, from today on, for one registrar. */
export function leaveFinder(r: Rota, who: number, today: string): LeaveDay[] {
  return r.days
    .filter(d => d.date > r.issuedTo && d.date >= today && !isWeekend(d.date))
    .map(d => {
      const away = d.cells.filter(isAway).length
      const role = fortnightOn(r, d.date)?.roles[who] ?? ''
      return { date: d.date, away, room: roomFor(away), holiday: d.holiday, warning: HARD_TO_LEAVE.includes(role) ? role : null }
    })
}

// ─── Warnings before publishing ────────────────────────────────

/** Tight gaps and a call the night before leave, from today on. Never stops a publish. */
export function rotaWarnings(r: Rota, today: string): string[] {
  const out: { date: string; text: string }[] = []
  r.names.forEach((name, who) => {
    // One call is one night, or any nights of the same Friday to Sunday.
    const calls: { start: string; end: string }[] = []
    for (const d of r.days) {
      if (d.cells[who] !== 'call') continue
      const last = calls[calls.length - 1]
      const sameWeekend = last && addDays(last.end, 1) === d.date && [6, 0].includes(weekdayOf(d.date))
      if (sameWeekend) last.end = d.date
      else calls.push({ start: d.date, end: d.date })
    }
    calls.forEach((c, i) => {
      const next = calls[i + 1]
      if (!next || next.start < today) return
      const clear = daysBetween(c.end, next.start) - 1
      if (clear < 2) {
        out.push({ date: next.start, text: `${name} has ${clear === 0 ? 'no clear nights' : 'one clear night'} between calls on ${shortDate(c.end)} and ${shortDate(next.start)}.` })
      }
    })
    r.days.forEach((d, i) => {
      const next = r.days[i + 1]?.cells[who] ?? ''
      if (d.date < today || d.cells[who] !== 'call' || !/^(al|el)/.test(next)) return
      out.push({ date: d.date, text: `${name} is on call on ${shortDate(d.date)}, the day before ${CELL_LABEL[next as 'al'].toLowerCase()}.` })
    })
  })
  return out.sort((a, b) => a.date.localeCompare(b.date)).map(w => w.text)
}

// ─── What changed ──────────────────────────────────────────────

export interface Change { date: string; end: string; text: string }

/**
 * Every difference between two versions, soonest first; the same change on
 * consecutive days is one line. `away: true` says only that somebody is away
 * and never which kind of leave, for the message the whole team reads.
 */
export function rotaChanges(before: Rota | null, after: Rota, opts: { away?: boolean } = {}): Change[] {
  if (!before) return []
  const out: { from: string; to: string; what: string }[] = []
  const open = new Map<string, { from: string; to: string; what: string }>()
  const note = (track: string, date: string, what: string) => {
    const last = open.get(track)
    if (last && last.what === what && addDays(last.to, 1) === date) { last.to = date; return }
    const line = { from: date, to: date, what }
    open.set(track, line); out.push(line)
  }
  const word = (c: Cell) => {
    if (c === '' || c === 'call') return ''
    return opts.away ? 'away' : CELL_LABEL[c].toLowerCase()
  }
  const onCall = (r: Rota, d: RotaDay | undefined) => {
    const i = d?.cells.indexOf('call') ?? -1
    return i < 0 ? 'nobody' : r.names[i]
  }
  const old = new Map(before.days.map(d => [d.date, d]))
  for (const d of after.days) {
    const was = old.get(d.date)
    const a = onCall(before, was), b = onCall(after, d)
    if (a !== b) note('call', d.date, `${a} → ${b}`)
    if ((was?.consultant ?? '') !== d.consultant) {
      note('consultant', d.date, `consultant ${was?.consultant || 'not given'} → ${d.consultant || 'not given'}`)
    }
    after.names.forEach((name, i) => {
      const j = before.names.indexOf(name)
      const x = word(was && j >= 0 ? was.cells[j] : ''), y = word(d.cells[i])
      if (x === y) return
      note(`leave-${i}`, d.date, x && y ? `${name}, ${x} → ${y}` : y ? `${name} now ${y === 'away' ? y : `on ${y}`}` : `${name} no longer ${x === 'away' ? x : `on ${x}`}`)
    })
    if ((was?.holiday ?? null) !== d.holiday) note('holiday', d.date, d.holiday ? `bank holiday added (${d.holiday})` : 'bank holiday removed')
  }
  const lines: Change[] = out.map(l => ({ date: l.from, end: l.to, text: `${dateRange(l.from, l.to)}: ${l.what}` }))
  for (const f of after.fortnights) {
    const was = before.fortnights.find(x => x.start === f.start)
    after.names.forEach((name, i) => {
      const j = before.names.indexOf(name)
      const x = was && j >= 0 ? was.roles[j] : 'no role'
      if (x !== f.roles[i]) lines.push({ date: f.start, end: fortnightEnd(f), text: `${dateRange(f.start, fortnightEnd(f))}: ${name}, ${x} → ${f.roles[i]}` })
    })
  }
  return lines.sort((a, b) => a.date.localeCompare(b.date))
}

/** The message for the group: what changed from `today` on, with no kind of leave named. */
export function groupMessage(before: Rota | null, after: Rota, today: string): string {
  const lines = rotaChanges(before, after, { away: true }).filter(c => c.end >= today)
  const head = `Cardiology rota updated, ${longDate(today)}. On call is issued to ${longDate(after.issuedTo)}.`
  const body = !before ? 'This is the first version online.'
    : lines.length === 0 ? 'No changes to dates still to come.'
    : lines.map(c => `• ${c.text}`).join('\n')
  return `${head}\n\n${body}\n\nYour calendar will catch up by itself, but Google can take a day. Same-day swaps are confirmed by message.`
}
