/**
 * The card check. Run with: npm run test:card-check
 *
 * `lib/cardCheck.ts` stands between a photograph and the course record, and
 * the bugs that matter are the ones that let a misread through:
 *
 *   1. Validation. A stroke index column that is not a permutation of 1–18,
 *      a half-read ladies card, a par of 45 — none of it may reach a diff.
 *   2. The photo is only the challenger. A card with no ladies row must
 *      never erase a stored ladies card; a missing slope challenges nothing.
 *   3. A stored null against a read value is an addition, not a mismatch.
 *   4. The apply guard. Updates come back off the wire, so a column outside
 *      the whitelist or a value outside its range is refused whole.
 */

import fs from 'fs'
import {
  normalizeCard, validateCard, diffCard, diffIsEmpty,
  holeUpdates, teeUpdates, validHoleUpdate, validTeeUpdate,
  newCourseRows, validateNewHoleRows, teeColourOf, teeColourFills, CARD_SCHEMA,
  EXTRACTION_PROMPT,
  type ExtractedCard, type ExtractedHole, type StoredHole, type StoredTee,
} from '../lib/cardCheck'
import { readCard, SECOND_LOOK_BY_MS, type AskClaude } from '../app/api/card-check/readCard'
import {
  readDistances, parseDistances, distanceOffer, mergeDistances, withDistances,
  distanceOf, distanceTotal, unitFor,
} from '../lib/distances'
import { stillReading } from '../app/api/card-check/stillReading'
import { KNOWN_TEE_NAMES, teeNameHasColour } from '../lib/teeColours'

let passed = 0, failed = 0
const failures: string[] = []
function ok(cond: boolean, label: string) {
  if (cond) passed++
  else { failed++; failures.push(label); console.log(`  FAIL  ${label}`) }
}
function eq(got: unknown, want: unknown, label: string) {
  const g = JSON.stringify(got), w = JSON.stringify(want)
  if (g === w) passed++
  else { failed++; failures.push(label); console.log(`  FAIL  ${label}\n        got  ${g}\n        want ${w}`) }
}
const section = (n: string) => console.log(`\n${n}`)

// ─── Fixtures ──────────────────────────────────────────────────
//
// A real-shaped par-72: four 3s, four 5s, ten 4s, SI a permutation.

const PARS = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4, 4]
const SIS  = [7, 11, 15, 1, 9, 13, 17, 3, 5, 8, 16, 12, 2, 10, 18, 14, 4, 6]

function goodHoles(): ExtractedHole[] {
  return PARS.map((par, i) => ({
    number: i + 1,
    par,
    strokeIndex: SIS[i],
    parLadies: null,
    strokeIndexLadies: null,
  }))
}

function goodCard(over: Partial<ExtractedCard> = {}): ExtractedCard {
  return { courseName: 'Portsalon', holes: goodHoles(), tees: [], ...over }
}

function storedHoles(): StoredHole[] {
  return PARS.map((par, i) => ({
    id: `h${i + 1}`,
    hole_number: i + 1,
    par,
    stroke_index: SIS[i],
    par_ladies: null,
    stroke_index_ladies: null,
  }))
}

const storedTees = (): StoredTee[] => [
  { id: 't-blue', name: 'Blue', gender: 'M', par: 72, course_rating: 71.4, slope: 125 },
  { id: 't-red',  name: 'Red',  gender: 'F', par: 74, course_rating: 72.8, slope: 128 },
]

// ─── Normalising the wire shape ────────────────────────────────

section('normalizeCard')
{
  const card = normalizeCard({
    courseName: null,
    holes: [
      { number: 2, par: 5, strokeIndex: 3, parLadies: null, strokeIndexLadies: null },
      { number: 1, par: 4, strokeIndex: 7, parLadies: null, strokeIndexLadies: null },
    ],
    tees: [{ name: '  Blue ', gender: 'M', par: 72, courseRating: null, slope: null }],
  })
  eq(card.holes.map(h => h.number), [1, 2], 'holes come out sorted by number')
  eq(card.tees[0].name, 'Blue', 'tee names trimmed')
}

// ─── Whether an extraction can be trusted ──────────────────────

section('validateCard: the good card passes')
eq(validateCard(goodCard()), [], 'a clean card has no problems')

section('validateCard: structure')
{
  const seventeen = goodCard()
  seventeen.holes = seventeen.holes.slice(0, 17)
  ok(validateCard(seventeen).length > 0, '17 holes is refused')

  const renumbered = goodCard()
  renumbered.holes[4] = { ...renumbered.holes[4], number: 9 }
  ok(validateCard(renumbered).length > 0, 'numbering that does not run 1–18 is refused')
}

section('validateCard: pars and indices')
{
  const badPar = goodCard()
  badPar.holes[6] = { ...badPar.holes[6], par: 45 }
  ok(validateCard(badPar).some(p => p.includes('hole 7')), 'a par of 45 is named, by hole')

  const nullSI = goodCard()
  nullSI.holes[0] = { ...nullSI.holes[0], strokeIndex: null as unknown as number }
  ok(validateCard(nullSI).length > 0, 'an unread stroke index column is refused')

  const dupSI = goodCard()
  dupSI.holes[1] = { ...dupSI.holes[1], strokeIndex: SIS[0] }
  ok(validateCard(dupSI).some(p => p.includes('1 to 18')), 'a duplicated stroke index breaks the permutation and is refused')
}

section('validateCard: the ladies card is all or nothing')
{
  const partial = goodCard()
  partial.holes = partial.holes.map((h, i) => i < 12 ? { ...h, parLadies: h.par } : h)
  ok(validateCard(partial).some(p => p.includes('12 of 18')), 'ladies par on 12 holes is a misread, not a partial truth')

  const fullLadies = goodCard()
  fullLadies.holes = fullLadies.holes.map(h => ({
    ...h, parLadies: h.par === 3 ? 4 : h.par, strokeIndexLadies: h.strokeIndex,
  }))
  eq(validateCard(fullLadies), [], 'a complete ladies card passes')

  const badLadiesSI = goodCard()
  badLadiesSI.holes = badLadiesSI.holes.map(h => ({ ...h, strokeIndexLadies: 3 }))
  ok(validateCard(badLadiesSI).length > 0, 'ladies SIs that are not a permutation are refused')
}

section('validateCard: ranges')
{
  const badSlope = goodCard({ tees: [{ name: 'Blue', gender: 'M', par: 72, courseRating: 71.4, slope: 300 }] })
  ok(validateCard(badSlope).some(p => p.includes('55 to 155')), 'a slope of 300 is refused')

  const badCR = goodCard({ tees: [{ name: 'Blue', gender: 'M', par: 72, courseRating: 714, slope: 125 }] })
  ok(validateCard(badCR).length > 0, 'a course rating of 714 is refused')
}

// ─── The diff ──────────────────────────────────────────────────

section('diffCard: agreement is empty')
{
  const d = diffCard(goodCard({
    tees: [{ name: 'blue', gender: 'M', par: 72, courseRating: 71.4, slope: 125 }],
  }), storedHoles(), storedTees())
  ok(diffIsEmpty(d), 'a photo that matches the record changes nothing')
  eq(d.unmatchedTees, [], 'and reports nothing unmatched')
}

section('diffCard: the numbers that matter')
{
  const card = goodCard()
  card.holes[3] = { ...card.holes[3], par: 5 }           // stored 4
  card.holes[9] = { ...card.holes[9], strokeIndex: 6 }   // stored 8…
  card.holes[17] = { ...card.holes[17], strokeIndex: 8 } // …swapped with 6
  const d = diffCard(card, storedHoles(), storedTees())
  eq(d.holeChanges.map(c => `${c.holeNumber}:${c.column}:${c.from}>${c.to}`),
    ['4:par:4>5', '10:stroke_index:8>6', '18:stroke_index:6>8'],
    'a par change and an SI swap are found, and nothing else')
  // Hole 4 par 4→5 lifts the men's total to 73, and the tee par follows —
  // PH = HI × Slope ÷ 113 + CR − Par reads tees.par, so leaving it behind
  // would mis-hand every playing handicap.
  eq(d.teeChanges.map(c => `${c.teeId}:${c.column}:${c.from}>${c.to}`),
    ['t-blue:par:72>73'],
    'the tee par follows the hole total when the card prints no tee par')
}

section('diffCard: the photo is only the challenger')
{
  const withLadies = storedHoles().map(h => ({ ...h, par_ladies: h.par, stroke_index_ladies: h.stroke_index }))
  const d = diffCard(goodCard(), withLadies, storedTees())
  ok(diffIsEmpty(d), 'a card with no ladies row never erases a stored ladies card')

  const noRatings = goodCard({ tees: [{ name: 'Blue', gender: 'M', par: null, courseRating: null, slope: null }] })
  const d2 = diffCard(noRatings, storedHoles(), storedTees())
  eq(d2.teeChanges, [], 'a tee the photo printed no ratings for challenges nothing')
}

section('diffCard: additions from null')
{
  const card = goodCard()
  card.holes = card.holes.map(h => ({ ...h, parLadies: h.par, strokeIndexLadies: h.strokeIndex }))
  const d = diffCard(card, storedHoles(), storedTees())
  eq(d.holeChanges.length, 36, 'a ladies card lands as 18 pars and 18 indices')
  ok(d.holeChanges.every(c => c.from === null), 'each shown as an addition, from nothing')
}

section('diffCard: tees')
{
  const card = goodCard({
    tees: [
      { name: 'BLUE', gender: 'M', par: 72, courseRating: 72.1, slope: 129 },
      { name: 'Green', gender: 'M', par: 70, courseRating: 69.0, slope: 119 },
    ],
  })
  const d = diffCard(card, storedHoles(), storedTees())
  eq(d.teeChanges.map(c => `${c.teeId}:${c.column}:${c.to}`),
    ['t-blue:course_rating:72.1', 't-blue:slope:129'],
    'matched case-insensitively; the printed CR and slope correct the stored ones')
  eq(d.unmatchedTees, ['Green (men)'], 'a tee the record does not hold is reported, never written')
}

section('diffCard: a ladies tee par follows the ladies total')
{
  const card = goodCard({
    tees: [{ name: 'Red', gender: 'F', par: null, courseRating: null, slope: null }],
  })
  card.holes = card.holes.map(h => ({
    ...h, parLadies: h.par === 3 ? 4 : h.par, strokeIndexLadies: h.strokeIndex,
  }))
  // Ladies total: the four par 3s become 4s → 72 + 4 = 76; stored red par 74.
  const d = diffCard(card, storedHoles(), storedTees())
  ok(d.teeChanges.some(c => c.teeId === 't-red' && c.column === 'par' && c.to === 76),
    'the red tee par is checked against the ladies hole total, not the men\'s')
}

// ─── Turning a diff into writes ────────────────────────────────

section('holeUpdates / teeUpdates')
{
  const card = goodCard()
  card.holes[3] = { ...card.holes[3], par: 5, strokeIndex: 2 }
  card.holes[12] = { ...card.holes[12], strokeIndex: 1 }
  const d = diffCard(card, storedHoles(), storedTees())
  const ups = holeUpdates(d)
  eq(ups.map(u => u.holeNumber), [4, 13], 'one update per hole, in hole order')
  eq(ups[0].fields, { par: 5, stroke_index: 2 }, 'both of a hole\'s changes in one update')
  ok(ups.every(validHoleUpdate), 'what this module builds, its own guard accepts')

  const teeUps = teeUpdates(d)
  ok(teeUps.every(validTeeUpdate), 'tee updates pass their guard too')
}

section('the apply guard refuses what the routes must never write')
{
  ok(!validHoleUpdate({ holeNumber: 4, fields: { id: 9 } }), 'a column outside the card is refused')
  ok(!validHoleUpdate({ holeNumber: 4, fields: { course_id: 3 } }), 'course_id especially')
  ok(!validHoleUpdate({ holeNumber: 4, fields: { par: 45 } }), 'a par of 45 is refused')
  ok(!validHoleUpdate({ holeNumber: 4, fields: { stroke_index: 3.5 } }), 'a fractional index is refused')
  ok(!validHoleUpdate({ holeNumber: 0, fields: { par: 4 } }), 'hole 0 is refused')
  ok(!validHoleUpdate({ holeNumber: 4, fields: {} }), 'an empty update is refused')
  ok(!validHoleUpdate({ holeNumber: 4, fields: { yardage_blue: 410 } }), 'the old yards columns are no longer written')
  ok(!validTeeUpdate({ teeId: 't-blue', fields: { gender: 1 } }), 'a tee column outside par/CR/slope is refused')
  ok(!validTeeUpdate({ teeId: 't-blue', fields: { slope: 300 } }), 'a slope of 300 is refused')
  ok(validTeeUpdate({ teeId: 't-blue', fields: { course_rating: 71.4 } }), 'a fractional course rating is allowed — CR is decimal')
  ok(!validTeeUpdate({ teeId: '', fields: { slope: 125 } }), 'a blank tee id is refused')
}

// ─── A course with no card at all ──────────────────────────────

section('newCourseRows — the first photo becomes the card')
{
  const { holes: rows, tees, skippedTees } = newCourseRows(goodCard({
    tees: [
      { name: 'Blue', gender: 'M', par: null, courseRating: 71.4, slope: 125 },
      { name: 'Red', gender: 'F', par: 74, courseRating: 72.8, slope: 128 },
      { name: 'White', gender: 'M', par: 72, courseRating: null, slope: 120 },
      { name: 'Blue', gender: 'M', par: 70, courseRating: 70.0, slope: 118 },
    ],
  }))
  eq(rows.length, 18, 'eighteen hole rows')
  eq(rows[0].hole_number, 1, 'numbered from one')
  eq(rows[0].par, PARS[0], 'pars carried over')
  eq(rows[0].stroke_index, SIS[0], 'indices carried over')
  eq(rows[0].par_ladies, null, 'no ladies card, null ladies columns')

  eq(tees.length, 2, 'only fully-rated tees become rows, first reading wins')
  eq(tees[0], { name: 'Blue', gender: 'M', par: 72, course_rating: 71.4, slope: 125 },
    'a tee with no printed par gets the hole total')
  eq(tees[1].par, 74, 'a printed tee par is kept')
  eq(skippedTees, ["White (men)"], 'a tee without ratings is reported, never written')

  ok(validateNewHoleRows(rows as unknown[]).length === 0, 'what this module builds, its own guard accepts')
}

section('validateNewHoleRows — the create guard refuses a bad card off the wire')
{
  const good = newCourseRows(goodCard()).holes as unknown[]
  ok(validateNewHoleRows(good.slice(0, 17)).length > 0, 'seventeen holes are refused')
  const renumbered = (newCourseRows(goodCard()).holes).map(h => ({ ...h, hole_number: h.hole_number === 18 ? 1 : h.hole_number }))
  ok(validateNewHoleRows(renumbered as unknown[]).length > 0, 'numbers off 1..18 are refused')
  const badSi = (newCourseRows(goodCard()).holes).map(h => ({ ...h, stroke_index: 1 }))
  ok(validateNewHoleRows(badSi as unknown[]).length > 0, 'a broken SI permutation is refused')
  const smuggled = (newCourseRows(goodCard()).holes).map(h => ({ ...h, course_id: 'x' }))
  ok(validateNewHoleRows(smuggled as unknown[]).length > 0, 'a smuggled extra column is refused')
  const halfLadies = (newCourseRows(goodCard()).holes).map((h, i) => ({ ...h, par_ladies: i < 9 ? 4 : null }))
  ok(validateNewHoleRows(halfLadies as unknown[]).length > 0, 'a half ladies card is refused')
  const badYards = (newCourseRows(goodCard()).holes).map((h, i) => (i === 0 ? { ...h, yardage_blue: 9999 } : h))
  ok(validateNewHoleRows(badYards as unknown[]).length > 0, 'an impossible yardage is refused')
}

// ─── The prompt holds its traps ────────────────────────────────

section('the extraction prompt names the traps')
ok(/permutation of 1 to 18/.test(EXTRACTION_PROMPT), 'the permutation rule is stated')
ok(/[Ll]adies/.test(EXTRACTION_PROMPT), 'the ladies rows are called out')
ok(/OUT, IN and TOTAL/.test(EXTRACTION_PROMPT), 'totals are excluded')
ok(/slope/i.test(EXTRACTION_PROMPT), 'tee ratings are asked for')
ok(/never convert/.test(EXTRACTION_PROMPT) && /not_stated/.test(EXTRACTION_PROMPT), 'distances are read as printed, and an unstated unit is said to be')

section('Tee colours — only for names that do not already say one (Ross, 11 Nov 2026)')
{
  ok((CARD_SCHEMA.properties.tees.items.required as readonly string[]).includes('colour'),
    'the extraction is asked a colour for every tee')
  ok(/ONLY for a tee whose name is not one of/.test(EXTRACTION_PROMPT) && /#RRGGBB/.test(EXTRACTION_PROMPT),
    '  …but told to leave the colours it already knows null')
  eq([teeColourOf('#a8a29e'), teeColourOf(' #C8B07A '), teeColourOf('grey'), teeColourOf('#fff'), teeColourOf(null)],
    ['#A8A29E', '#C8B07A', null, null, null], 'only a six-digit hex is kept, upper case')

  // The names the styles colour already: the one list, held to the dots.
  const styles = fs.readFileSync('app/components/scorecardStyle.ts', 'utf-8')
  const dotNames = [...styles.slice(styles.indexOf('export const TEE_DOT'), styles.indexOf('/** A tee')).matchAll(/^\s+(\w+):\s+`bg-/gm)].map(m => m[1])
  eq([...KNOWN_TEE_NAMES].sort(), dotNames.sort(), 'the known names are exactly the ones TEE_DOT colours')
  ok(teeNameHasColour(' granite ') && !teeNameHasColour('Heather'), '  …matched without regard to case or spaces')

  const read = normalizeCard({
    courseName: null, holes: [],
    tees: [
      { name: 'Heather', gender: 'M', par: 72, courseRating: 70.1, slope: 124, colour: '#8f6fa0' },
      { name: 'Odd', gender: 'M', par: 72, courseRating: null, slope: null, colour: 'mauve' },
      { name: 'Granite', gender: 'M', par: 72, courseRating: 70.1, slope: 124, colour: '#8f8a85' },
    ],
  })
  eq(read.tees.map(t => t.colour), ['#8F6FA0', null, null],
    'the read keeps a hex for an unknown name, drops a word, and ignores one for a known name')

  const rows = newCourseRows(goodCard({
    tees: [
      { name: 'Heather', gender: 'M', par: 72, courseRating: 70.1, slope: 124, colour: '#8F6FA0' },
      { name: 'Blue', gender: 'M', par: 72, courseRating: 71.4, slope: 125, colour: '#3D6FB6' },
    ],
  })).tees
  eq(rows.map(t => t.colour ?? null), ['#8F6FA0', null], 'a new card\'s tees carry a colour only where the name had none')
  ok(!('colour' in rows[1]), '  …and leave the column out for Blue')

  const stored = [
    { ...storedTees()[0], name: 'Heather', colour: null },
    { ...storedTees()[1], colour: '#C62F3A' },
  ]
  const fills = teeColourFills(goodCard({
    tees: [
      { name: 'Heather', gender: 'M', par: 72, courseRating: 71.4, slope: 125, colour: '#8F6FA0' },
      { name: 'Red', gender: 'F', par: 74, courseRating: 72.8, slope: 128, colour: '#DD2222' },
      { name: 'Birch', gender: 'M', par: 72, courseRating: 70.1, slope: 124, colour: '#D8C8A8' },
    ],
  }), stored)
  eq(fills, [{ teeId: 't-blue', teeName: 'Heather', gender: 'M', colour: '#8F6FA0' }],
    'a stored tee with no colour is offered the photo\'s; one with a colour, or a name that has one, is not; an unknown tee is not invented')

  const route = fs.readFileSync('app/api/card-check/apply/route.ts', 'utf-8')
  ok(/update\(\{ colour: c\.colour \}\)/.test(route) && route.includes('teeColourOf(c.colour)'),
    'the apply route writes only checked colours, after the yes')
  ok(/if \(error && colour && \/colour\//.test(route), '  …and a new tee still saves before migration 075')
  ok(styles.includes('export function teeSwatch'), 'a stored colour is drawn on the tee dot, the name\'s guess behind it')
}

// ─── Distances: the course's own unit, its own tee names ──────

section('Distances — the native unit and tee names, never converted (Ross, 30 Dec 2026)')
{
  const row = (n: number) => PARS.map(p => p * n)
  const read = readDistances({ unit: 'metres', tees: [
    { tee: ' Green ', holes: row(90) },
    { tee: 'Medal Tees', holes: row(85) },
    { tee: 'Short', holes: row(80).slice(0, 17) },
    { tee: 'Empty', holes: PARS.map(() => null) },
  ] })!
  eq([read.unit, Object.keys(read.tees)], ['m', ['green', 'medal']],
    'any tee name is kept, in the card\'s unit; a row that is not eighteen, or has nothing in it, is not')
  eq(read.tees.green, row(90), '  …and the figures are as printed')
  eq(readDistances({ unit: 'metres', tees: [] }), null, 'a card with no distances offers none')
  const odd = readDistances({ unit: 'yards', tees: [{ tee: 'Blue', holes: row(100).map((v, i) => i === 3 ? 4100 : v) }] })!
  eq(odd.tees.blue[3], null, 'a figure that cannot be right is dropped')
  eq(validateCard(goodCard({ distances: odd })), [], '  …and never fails the card')

  const unsaid = readDistances({ unit: 'not_stated', tees: [{ tee: 'Green', holes: row(90) }] })!
  eq(unsaid.unit, null, 'a card that does not say its unit is not guessed at')
  eq(parseDistances(unsaid), null, '  …and cannot be saved until somebody says')
  eq(parseDistances({ unit: 'feet', tees: { green: row(90) } }), null, 'no other unit gets in')

  const stored = { unit: 'm' as const, tees: { green: row(90), medal: row(85) } }
  eq(distanceOffer(read, stored), null, 'distances the course already holds are not offered again')
  eq(distanceOffer(unsaid, stored), null, '  …nor asked about, where the figures are the stored ones')
  ok(distanceOffer({ ...read, unit: 'yd' }, stored) !== null, 'the same figures in the other unit are news')

  const gap = { unit: 'm' as const, tees: { green: row(91).map((v, i) => i === 0 ? null : v) } }
  const merged = mergeDistances(stored, gap)
  eq([merged.tees.green[0], merged.tees.green[1], merged.tees.medal[0]], [360, 455, 340],
    'a newer photo wins, and a hole or tee it did not read keeps its figure')
  eq(Object.keys(mergeDistances(stored, { unit: 'yd', tees: { green: row(100) } }).tees), ['green'],
    'a change of unit keeps nothing old: never half metres, half yards')

  const holes = withDistances(storedHoles().map(h => ({ ...h, yardage_green: 1, yardage_blue: 400 })), merged)
  eq(distanceOf(holes[1], 'Green'), { value: 455, unit: 'm' }, 'a hole says its distance with its unit')
  eq(distanceOf(holes[1], 'Blue'), { value: 400, unit: 'yd' }, 'distances saved before stay yards')
  eq(distanceOf(holes[1], 'Gold'), null, 'a tee with none has none')
  eq([unitFor(holes, 'Green'), unitFor(holes, 'Blue')], ['m', 'yd'], '  …and the column is headed to match')
  eq([distanceTotal(holes, 'Blue'), distanceTotal(holes, 'Gold')], [7200, null], 'totals add up, or are not given')
  const missing = withDistances(storedHoles().map(h => ({ ...h, yardage_green: 400 })), gap)
  eq([distanceOf(missing[0], 'Green'), distanceTotal(missing, 'Green')], [null, null],
    'an unread metre is never filled in with an old yard, and a nine with a gap has no total')

  const apply = fs.readFileSync('app/api/card-check/apply/route.ts', 'utf-8')
  ok(apply.includes('parseDistances(body?.distances)') && apply.includes('mergeDistances('), 'the save step checks and lays them over')
}

// ─── The second look ───────────────────────────────────────────

async function secondLook() {
  section('A reading that does not hold together gets one second look')
  const wire = (holes: ExtractedHole[]) => JSON.stringify({
    courseName: 'Portsalon', tees: [], holes,
  })
  const good = wire(goodHoles())
  const bad = wire(goodHoles().map((h, i) => (i === 1 ? { ...h, strokeIndex: SIS[0] } : h)))
  type Answer = Awaited<ReturnType<AskClaude>>
  const say = (text: string, stop_reason: string = 'end_turn') =>
    ({ stop_reason, content: [{ type: 'text', text, citations: null }] }) as Answer

  const run = async (answers: (Answer | Error)[], clock: number[] = []) => {
    const asked: { roles: string[]; last: string; effort: string }[] = []
    const reading = await readCard('photo', 'image/jpeg', async (messages, effort) => {
      const last = messages[messages.length - 1].content
      asked.push({ roles: messages.map(m => m.role), last: typeof last === 'string' ? last : '', effort })
      const a = answers[asked.length - 1]
      if (a instanceof Error) throw a
      return a
    }, () => clock.shift() ?? 0)
    return { reading, asked }
  }

  const once = await run([say(good)])
  ok(once.reading.ok && once.asked.length === 1, 'a clean reading is asked for once')

  const mended = await run([say(bad), say(good)])
  ok(mended.reading.ok && mended.reading.looks === 2, 'a broken one is looked at again, and the mended card is taken')
  eq(mended.asked[1].roles, ['user', 'assistant', 'user'], '  …with the first answer handed back')
  ok(mended.asked[1].last.includes('do not make a full set of 1 to 18'), '  …and told exactly what was wrong')
  ok(/return null rather than a figure chosen/.test(mended.asked[1].last), '  …but never to make the sums work')

  const still = await run([say(bad), say(bad), say(good)])
  ok(!still.reading.ok && still.reading.reason === 'unclear' && still.asked.length === 2, 'still broken after two, it is refused')

  const garbled = await run([say('{"holes"', 'schema_enforcement_failed'), say(good)])
  ok(garbled.reading.ok && garbled.asked[1].roles.length === 1, 'an answer that never fitted the form is asked afresh')
  const half = await run([say(good, 'schema_enforcement_failed'), say(good, 'schema_enforcement_failed')])
  ok(!half.reading.ok, '  …and is never trusted, even where it reads')

  for (const stop of ['refusal', 'max_tokens']) {
    const r = await run([say(good, stop), say(good)])
    ok(!r.reading.ok && r.asked.length === 1, `${stop} is an answer, not a reason to ask again`)
  }
  const late = await run([say(bad), say(good)], [0, SECOND_LOOK_BY_MS + 1])
  ok(!late.reading.ok && late.asked.length === 1, 'with no time left the first refusal stands')
  const lost = await run([say(bad), new Error('timed out')])
  ok(!lost.reading.ok && lost.reading.problems.length > 0, 'a second look that fails keeps the first one\'s reasons')
}

async function phoneKeptOnTheLine() {
  section('The phone hears something while a slow card is read (30 Dec 2026)')
  const slow = new Promise(r => setTimeout(() => r({ ok: true, courseName: 'Castle' }), 120))
  const res = stillReading(slow, 25)
  const reader = res.body!.getReader()
  const began = Date.now()
  const first = await reader.read()
  ok(Date.now() - began < 80 && new TextDecoder().decode(first.value).trim() === '', 'a blank line goes out at once')
  let text = '', pieces = 1
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    pieces++
    text += new TextDecoder().decode(value)
  }
  ok(pieces >= 4, '  …and keeps going until the answer')
  eq(JSON.parse(text), { ok: true, courseName: 'Castle' }, '  …which reads exactly as sent')
  const broke = JSON.parse(await stillReading(Promise.reject(new Error('x')), 25).text())
  ok(broke.ok === false && typeof broke.message === 'string', 'a failure still arrives in words')
  const route = fs.readFileSync('app/api/card-check/route.ts', 'utf-8')
  ok(/return stillReading\(handle\(req\)/.test(route), 'the route answers through it')
}

// ─── Result ────────────────────────────────────────────────────

secondLook().then(phoneKeptOnTheLine).then(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) {
    console.log(failures.map(f => `  - ${f}`).join('\n'))
    process.exit(1)
  }
}).catch(e => { console.error(e); process.exit(1) })
