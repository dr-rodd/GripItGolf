// One registrar's calendar feed (RFC 5545). Pure.
//
// Every date is VALUE=DATE, so it names a day and not an instant: no time
// zone and no clock change can move it. A UID is made of the kind of entry,
// its first day and the registrar's column, never the private link, so a
// republished rota changes the same event and a new link adds no second copy.

import {
  CELL_LABEL, addDays, callRuns, consultantLine, fortnightEnd, isProvisional, leaveRuns, type Rota,
} from './rota'

const TTL = 'PT1H'

const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Folded at 75 octets, never inside a character. */
export function foldLine(line: string): string {
  const out: string[] = []
  let cur = '', size = 0
  for (const ch of line) {
    const n = Buffer.byteLength(ch)
    if (size + n > 75) { out.push(cur); cur = ' '; size = 1 }
    cur += ch; size += n
  }
  out.push(cur)
  return out.join('\r\n')
}

const day = (d: string) => d.replace(/-/g, '')
const stamp = (at: Date) => at.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

interface Entry { uid: string; start: string; end: string; summary: string; description?: string; free?: boolean }

export function feedEntries(r: Rota, who: number): Entry[] {
  const calls = callRuns(r, who).map((c): Entry => {
    const consultants = consultantLine(c)
    return { uid: `call-${c.start}`, start: c.start, end: c.end, summary: '📞 On call', description: consultants ? `Consultant: ${consultants}` : undefined }
  })
  const leave = leaveRuns(r, who).map((l): Entry =>
    // Requested leave that is approved stays the same event.
    ({ uid: `${l.kind.replace('_req', '')}-${l.start}`, start: l.start, end: l.end, summary: CELL_LABEL[l.kind] }))
  const roles = r.fortnights.map((f): Entry => ({
    uid: `role-${f.start}`, start: f.start, end: fortnightEnd(f), free: true,
    summary: `${f.roles[who]}${isProvisional(r, f) ? ' (provisional)' : ''}`,
  }))
  const holidays = r.days.filter(d => d.holiday).map((d): Entry =>
    ({ uid: `holiday-${d.date}`, start: d.date, end: d.date, free: true, summary: holidayName(d.holiday!) }))
  return [...roles, ...holidays, ...leave, ...calls]
}

/** The workbook's short flag as a calendar says it. */
export function holidayName(flag: string): string {
  return flag === 'BANK HOLIDAY' ? 'Bank holiday' : `Bank holiday (${flag.replace(/ BH$/, '').replace('Easter Mon', 'Easter Monday')})`
}

export function buildFeed(rota: Rota | null, who: number, publishedAt: Date): string {
  const at = stamp(publishedAt)
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cardio Rota//Rota feed//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Cardio Rota', 'X-WR-TIMEZONE:Europe/Dublin',
    `REFRESH-INTERVAL;VALUE=DURATION:${TTL}`, `X-PUBLISHED-TTL:${TTL}`,
  ]
  for (const e of rota && who >= 0 ? feedEntries(rota, who) : []) {
    lines.push(
      'BEGIN:VEVENT', `UID:${e.uid}-r${who + 1}@rota.greendot.live`, `DTSTAMP:${at}`, `LAST-MODIFIED:${at}`,
      `DTSTART;VALUE=DATE:${day(e.start)}`, `DTEND;VALUE=DATE:${day(addDays(e.end, 1))}`,
      `SUMMARY:${escapeText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
      `TRANSP:${e.free ? 'TRANSPARENT' : 'OPAQUE'}`, 'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
