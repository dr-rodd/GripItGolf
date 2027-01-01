// An invented rota for test:rota — nine people who do not exist. The real
// workbook never comes near this repository, which is public.

import { deflateRawSync, crc32 } from 'zlib'
import { ROLES, ROTA_DAYS, ROTA_START, WEEKDAYS, addDays, shortDate, weekdayOf } from '../../lib/rota/rota'

export const NAMES = ['Ada', 'Bram', 'Cleo', 'Dov', 'Esme', 'Finn', 'Gita', 'Hugo', 'Iris']
export const ISSUED_TO = '2027-04-18'
const COLS = 'EFGHIJKLM'.split('')

export type Grid = Map<string, string | number | { formula: string }>

/** Row of a date: 14 days and a heading to a fortnight, from row 4. */
export function rowOf(date: string): number {
  const n = Math.round((Date.parse(date) - Date.parse(ROTA_START)) / 86_400_000)
  return 4 + n + Math.floor(n / 14) + 1
}
export const cellOf = (name: string, date: string) => `${COLS[NAMES.indexOf(name)]}${rowOf(date)}`

const HOLIDAYS: Record<string, string> = {
  '2026-08-03': 'Aug BH', '2026-10-26': 'Oct BH', '2026-12-25': 'Christmas', '2026-12-26': "St Stephen's",
  '2027-01-01': 'New Year', '2027-02-01': "St Brigid's", '2027-03-17': "St Patrick's", '2027-03-29': 'Easter Mon',
  '2027-05-03': 'May BH', '2027-06-07': 'June BH',
}

/** Week by week: Monday to Thursday one each, Friday to Sunday one person. */
export function grid(): Grid {
  const g: Grid = new Map()
  g.set('A1', 'ROTA 2026 STAFF ISSUE')
  NAMES.forEach((n, i) => g.set(`${COLS[i]}2`, n))
  g.set('A3', 'Key'); g.set('E3', 'ON CALL')
  for (let n = 0; n < ROTA_DAYS; n++) {
    const d = addDays(ROTA_START, n), row = rowOf(d)
    if (n % 14 === 0) {
      g.set(`A${row - 1}`, `Fortnight ${n / 14 + 1}`)
      COLS.forEach((c, i) => g.set(`${c}${row - 1}`, ROLES[(i + n / 14) % 9]))
    }
    g.set(`B${row}`, WEEKDAYS[weekdayOf(d)].slice(0, 3))
    g.set(`C${row}`, shortDate(d).slice(4))
    if (HOLIDAYS[d]) g.set(`D${row}`, HOLIDAYS[d])
    if (d > ISSUED_TO) continue
    const week = Math.floor(n / 7), slot = Math.min(n % 7, 4)
    g.set(`${COLS[(week * 5 + slot * 2) % 9]}${row}`, 'ON CALL')
    g.set(`N${row}`, 'ZZ')
  }
  return g
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8)
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10)
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    parts.push(head, n, data); dir.push(c, n)
    at += 30 + n.length + data.length
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22), count = Object.keys(files).length
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, d, end])
}

export function workbook(g: Grid, opts: { sheet?: string; types?: string } = {}): Buffer {
  const strings: string[] = []
  const rows = new Map<number, string[]>()
  for (const [ref, v] of g) {
    const row = Number(ref.replace(/\D/g, ''))
    const cell = typeof v === 'object' ? `<c r="${ref}"><f>${esc(v.formula)}</f></c>`
      : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>`
      : `<c r="${ref}" t="s"><v>${strings.push(v) - 1}</v></c>`
    rows.set(row, [...(rows.get(row) ?? []), cell])
  }
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  return zip({
    '[Content_Types].xml': `<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="${opts.types ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'}"/></Types>`,
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="r"><sheets><sheet name="${opts.sheet ?? '📋 Rota'}" sheetId="1" r:id="rId7"/><sheet name="Other" sheetId="2" r:id="rId8"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId8" Target="worksheets/sheet2.xml"/><Relationship Id="rId7" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst>${strings.map((s, i) => i % 2 ? `<si><r><t xml:space="preserve">${esc(s)}</t></r><rPh><t>no</t></rPh></si>` : `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([r, c]) => `<row r="${r}">${c.join('')}</row>`).join('')}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
  })
}
