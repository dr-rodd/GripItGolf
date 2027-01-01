// The workbook → a rota, or the reasons it may not be published. Pure.

import type { CellValue, Sheet } from './xlsx'
import {
  BANK_HOLIDAYS, FORTNIGHT_DAYS, MONTHS, REGISTRARS, ROLES, ROTA_DAYS, ROTA_START, WEEKDAYS,
  addDays, shortDate, weekdayOf, type Cell, type Fortnight, type Rota, type RotaDay,
} from './rota'

export const SHEET_NAME = '📋 Rota'
const FIRST_ROW = 4
const LAST_ROW = 393
const COLS = ['E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']

/** Every value a day cell may hold, and what is kept of it (lib/rota/rota.ts, Cell). */
const CELLS: Record<string, Cell> = {
  '': '', 'ON CALL': 'call', 'AL': 'al', 'AL (req)': 'al_req', 'EL': 'el', 'EL (req)': 'el_req',
  'Sick': 'away', 'Other': 'away', 'Off-call req': '', 'BH': '',
}

export type Parsed = { ok: true; rota: Rota; notes: string[] } | { ok: false; problems: string[] }

const plain = (s: string) => s.replace(/[\uFE0E\uFE0F\u200B]/g, '').replace(/[\s\u00A0]+/g, ' ').trim()
const quotes = (s: string) => s.replace(/['‘`´]/g, '’')
const HOLIDAYS = new Map<string, string>(BANK_HOLIDAYS.map(h => [h.toLowerCase(), h]))

/** The nine first names, in the workbook's order, from ROTA_NAMES ("Ann, Bob, …"). Null when not set up. */
export function readNames(raw: string | undefined): string[] | null {
  const names = (raw ?? '').split(',').map(plain).filter(Boolean)
  return names.length === REGISTRARS && new Set(names).size === REGISTRARS ? names : null
}

/** What column C says against the date the row must be — null when it agrees. */
function dateIssue(v: CellValue | undefined, date: string): string | null {
  const text = plain(v?.text ?? '')
  const [y, m, d] = date.split('-').map(Number)
  if (v?.numeric) {
    // A real Excel date: days since 30 December 1899.
    return addDays('1899-12-30', Math.floor(Number(text))) === date ? null : 'the date in column C is a different day'
  }
  const at = /(\d{1,2})(?:st|nd|rd|th)?[\s\-/]+([A-Za-z]{3,9})\.?(?:[\s\-/,]+(\d{4}|\d{2}))?/.exec(text)
  const month = at ? MONTHS.findIndex(n => n.toLowerCase().startsWith(at[2].toLowerCase().slice(0, 3))) + 1 : 0
  if (!at || month === 0) return text ? `column C says “${text.slice(0, 30)}”, which isn’t a day and month` : 'column C is empty'
  const year = at[3] ? (at[3].length === 2 ? 2000 + Number(at[3]) : Number(at[3])) : y
  return Number(at[1]) === d && month === m && year === y ? null : `column C says “${text.slice(0, 30)}”`
}

export function parseRota(sheet: Sheet, names: readonly string[]): Parsed {
  const problems: string[] = [], notes: string[] = []
  const raw = (ref: string) => sheet.cells.get(ref)
  const at = (ref: string) => plain(raw(ref)?.text ?? '')

  if (plain(sheet.name) !== plain(SHEET_NAME)) {
    return { ok: false, problems: [`The first sheet is called “${plain(sheet.name).slice(0, 40)}”. It must be “${SHEET_NAME}”.`] }
  }
  if (/WORKING\s*MASTER/i.test(at('A1'))) {
    return { ok: false, problems: ['This is the working master. Upload the staff issue instead.'] }
  }
  COLS.forEach((c, i) => {
    if (at(`${c}2`) !== names[i]) problems.push(`Cell ${c}2 should be ${names[i]}, but it says “${at(`${c}2`).slice(0, 30) || 'nothing'}”.`)
  })
  if (problems.length) return { ok: false, problems }

  const days: RotaDay[] = []
  const fortnights: Fortnight[] = []
  for (let row = FIRST_ROW; row <= LAST_ROW; row++) {
    const date = addDays(ROTA_START, days.length)
    const unsaved = ['A', 'B', 'C', 'D', ...COLS, 'N'].find(c => raw(`${c}${row}`)?.unsaved)
    if (unsaved) problems.push(`Cell ${unsaved}${row} holds a formula with no saved result. Open the workbook in Excel, save it and upload it again.`)

    if (/^Fortnight/i.test(at(`A${row}`))) {
      if (days.length !== fortnights.length * FORTNIGHT_DAYS) {
        problems.push(`Row ${row}: a fortnight starts on ${shortDate(date, true)}, but the one before it does not have 14 days.`)
      }
      const roles = COLS.map(c => at(`${c}${row}`))
      roles.forEach((role, i) => {
        if (!(ROLES as readonly string[]).includes(role)) problems.push(`Fortnight from ${shortDate(date, true)}: ${names[i]} has “${role.slice(0, 30) || 'no role'}”, which isn’t one of the nine roles.`)
      })
      for (const role of ROLES) {
        const n = roles.filter(r => r === role).length
        if (n !== 1) problems.push(`Fortnight from ${shortDate(date, true)}: ${role} appears ${n === 0 ? 'for nobody' : `${n} times`}. It must appear once.`)
      }
      fortnights.push({ start: date, roles })
      continue
    }

    const weekday = WEEKDAYS[weekdayOf(date)]
    const said = at(`B${row}`).toLowerCase()
    if (said.length < 3 || !weekday.toLowerCase().startsWith(said.replace(/\.$/, ''))) {
      problems.push(`${shortDate(date, true)} (row ${row}): column B says “${at(`B${row}`).slice(0, 30) || 'nothing'}”, not ${weekday}.`)
    }
    const issue = dateIssue(raw(`C${row}`), date)
    if (issue) problems.push(`${shortDate(date, true)} (row ${row}): ${issue}.`)

    const cells = COLS.map((c, i): Cell => {
      const v = at(`${c}${row}`)
      if (Object.hasOwn(CELLS, v)) return CELLS[v]
      problems.push(`${shortDate(date, true)}: ${names[i]} has “${v.slice(0, 30)}”, which isn’t an entry the rota uses.`)
      return ''
    })
    let consultant = at(`N${row}`)
    if (consultant && !/^[\p{L}][\p{L}.\s/&+,-]{0,11}$/u.test(consultant)) {
      notes.push(`${shortDate(date, true)}: column N is not consultant initials, so it was left out.`)
      consultant = ''
    }
    days.push({ date, holiday: HOLIDAYS.get(quotes(at(`D${row}`)).toLowerCase()) ?? null, consultant, cells })
  }

  if (days.length !== ROTA_DAYS) problems.push(`There are ${days.length} day rows. There should be ${ROTA_DAYS}.`)
  if (fortnights.length !== ROTA_DAYS / FORTNIGHT_DAYS) problems.push(`There are ${fortnights.length} fortnight rows. There should be ${ROTA_DAYS / FORTNIGHT_DAYS}.`)

  const issuedTo = days.reduce((last, d) => (d.cells.includes('call') ? d.date : last), '')
  if (!issuedTo) problems.push('Nobody is on call on any day.')
  for (const d of days) {
    if (d.date > issuedTo) break
    const on = d.cells.flatMap((c, i) => (c === 'call' ? [names[i]] : []))
    if (on.length !== 1) problems.push(`${shortDate(d.date, true)}: ${on.length === 0 ? 'nobody is on call' : `${on.join(' and ')} are all on call`}. There must be exactly one.`)
  }

  if (problems.length) return { ok: false, problems }
  return { ok: true, rota: { v: 1, names: [...names], issuedTo, days, fortnights }, notes }
}
