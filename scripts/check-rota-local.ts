/**
 * The real rota workbook against its known totals. Run with:
 *   npm run rota:check
 *
 * Both files stay on your computer, in /private (git-ignored — this
 * repository is public): one .xlsx, and rota-expected.json —
 *   { "names": ["…", nine], "issuedTo": "YYYY-MM-DD",
 *     "nights": [nine numbers], "al": [nine], "el": [nine],
 *     "calls": [{ "who": "…", "start": "…", "end": "…" }] }
 * It prints both ways of counting leave, with and without "(req)".
 */

import fs from 'fs'
import path from 'path'
import { parseRota } from '../lib/rota/parse'
import { callRuns, rotaWarnings } from '../lib/rota/rota'
import { readFirstSheet } from '../lib/rota/xlsx'
import { irishToday } from '../lib/clubs'

const dir = path.join(__dirname, '../private')
const books = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.xlsx$/i.test(f) && !f.startsWith('~')) : []
if (books.length !== 1 || !fs.existsSync(path.join(dir, 'rota-expected.json'))) {
  console.error(`private/ needs one .xlsx and rota-expected.json (found ${books.length} workbooks).`)
  process.exit(1)
}
const want = JSON.parse(fs.readFileSync(path.join(dir, 'rota-expected.json'), 'utf8')) as {
  names: string[]; issuedTo: string; nights: number[]; al: number[]; el: number[]; calls: { who: string; start: string; end: string }[]
}
const parsed = parseRota(readFirstSheet(fs.readFileSync(path.join(dir, books[0]))), want.names)
if (!parsed.ok) { console.error(`${books[0]} cannot be published:`); parsed.problems.forEach(p => console.error(`  - ${p}`)); process.exit(1) }
const r = parsed.rota

let bad = 0
const check = (label: string, good: boolean, detail = '') => { if (!good) bad++; console.log(`${good ? 'ok  ' : 'FAIL'}  ${label}${good || !detail ? '' : ` — ${detail}`}`) }
const count = (kinds: string[]) => r.names.map((_, i) => r.days.filter(d => kinds.includes(d.cells[i])).length)
const row = (label: string, got: number[], exp: number[]) => check(label, got.join() === exp.join(), `got ${got.join(' ')}, want ${exp.join(' ')}`)

check(`issued to ${want.issuedTo}`, r.issuedTo === want.issuedTo, r.issuedTo)
row('nights on call', count(['call']), want.nights)
for (const [name, exp, kind] of [['AL', want.al, 'al'], ['EL', want.el, 'el']] as const) {
  const both = count([kind, `${kind}_req`]), only = count([kind])
  check(`${name} days`, [both, only].some(g => g.join() === exp.join()), `with (req) ${both.join(' ')}; without ${only.join(' ')}; want ${exp.join(' ')}`)
  console.log(`      ${name} matches ${both.join() === exp.join() ? 'with' : only.join() === exp.join() ? 'without' : 'neither with nor without'} "(req)"`)
}
for (const c of want.calls) {
  check(`${c.start} to ${c.end}: ${c.who}`, callRuns(r, r.names.indexOf(c.who)).some(x => x.start === c.start && x.end === c.end))
}
parsed.notes.forEach(n => console.log(`note  ${n}`))
console.log(`\n${rotaWarnings(r, irishToday(new Date())).length} warnings from today on.`)
if (bad) process.exit(1)
