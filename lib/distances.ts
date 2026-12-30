// How far each hole plays, as the course's own card prints it — the only
// copy of the rules (Ross, 30 Dec 2026: "keep the native course category").
//
// - **The course's own unit.** Metres or yards, whichever the card is in.
//   Never converted, and never shown without saying which.
// - **The course's own tee names.** Green or Medal holds distances as Blue
//   does, whether or not the tee is rated.
// - **Never a scoring figure.** Nothing here reaches points or a handicap,
//   so a distance that cannot be right is dropped rather than failing a
//   card whose pars and indices were read perfectly well.
//
// Stored whole on `courses.distances` (migration 110). Before that, eight
// `holes.yardage_*` columns held yards for eight tee names; they are still
// read for a tee with nothing here, and no longer written.
//
// Pure. No I/O.

export type DistanceUnit = 'm' | 'yd'

/** Eighteen figures a tee, first hole first; null where one was not read. */
export type TeeDistances = Record<string, (number | null)[]>

export type CourseDistances = { unit: DistanceUnit; tees: TeeDistances }

/** Read off a photo: the unit is null where the card does not say. */
export type ReadDistances = { unit: DistanceUnit | null; tees: TeeDistances }

export const UNIT_WORD: Record<DistanceUnit, string> = { m: 'metres', yd: 'yards' }
/** After a figure: "320 m", "350 yds". */
export const UNIT_SHORT: Record<DistanceUnit, string> = { m: 'm', yd: 'yds' }
/** At the head of a scorecard column. */
export const UNIT_HEAD: Record<DistanceUnit, string> = { m: 'Mtrs', yd: 'Yds' }

/** What a hole can measure, in either unit. */
const MIN = 50, MAX = 750
const MAX_TEES = 12

const isUnit = (u: unknown): u is DistanceUnit => u === 'm' || u === 'yd'

/** "Green Tees" and " green " are one tee. */
export const teeKey = (name: string | null | undefined) =>
  (name ?? '').trim().toLowerCase().replace(/\s+tees?$/, '')

const figure = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= MIN && v <= MAX ? v : null

/** Tees with eighteen places and something in them; anything else is dropped. */
function cleanTees(entries: [string, unknown][]): TeeDistances {
  const out: TeeDistances = {}
  for (const [name, holes] of entries) {
    const key = teeKey(name)
    // A row that is not eighteen long cannot say which hole is which.
    if (!key || key.length > 40 || key in out || !Array.isArray(holes) || holes.length !== 18) continue
    const row = holes.map(figure)
    if (row.some(v => v !== null)) out[key] = row
    if (Object.keys(out).length >= MAX_TEES) break
  }
  return out
}

/** Off the photo. Null when it gave no distances at all. */
export function readDistances(raw: unknown): ReadDistances | null {
  const r = raw as { unit?: unknown; tees?: unknown } | null | undefined
  if (!r || !Array.isArray(r.tees)) return null
  const tees = cleanTees(r.tees.map(t => [String(t?.tee ?? ''), t?.holes]))
  if (Object.keys(tees).length === 0) return null
  return { unit: r.unit === 'metres' ? 'm' : r.unit === 'yards' ? 'yd' : null, tees }
}

/** Off the database or the wire. Null unless it says its unit. */
export function parseDistances(raw: unknown): CourseDistances | null {
  const r = raw as { unit?: unknown; tees?: unknown } | null | undefined
  if (!r || !isUnit(r.unit) || typeof r.tees !== 'object' || r.tees === null || Array.isArray(r.tees)) return null
  const tees = cleanTees(Object.entries(r.tees))
  return Object.keys(tees).length === 0 ? null : { unit: r.unit, tees }
}

/** What the photo says that the course does not hold yet; null for nothing new. */
export function distanceOffer(read: ReadDistances | null, stored: CourseDistances | null): ReadDistances | null {
  if (!read) return null
  const known = stored && (read.unit === null || read.unit === stored.unit)
    && Object.entries(read.tees).every(([tee, row]) =>
      row.every((v, i) => v === null || v === stored.tees[tee]?.[i]))
  return known ? null : read
}

/**
 * The photo's distances over the stored ones. A hole it did not read keeps
 * its figure — unless the unit has changed, when nothing old is kept: one
 * course is never half metres and half yards.
 */
export function mergeDistances(stored: CourseDistances | null, next: CourseDistances): CourseDistances {
  if (!stored || stored.unit !== next.unit) return next
  const tees: TeeDistances = { ...stored.tees }
  for (const [tee, row] of Object.entries(next.tees)) {
    tees[tee] = row.map((v, i) => v ?? stored.tees[tee]?.[i] ?? null)
  }
  return { unit: next.unit, tees }
}

// ─── On a scorecard ───────────────────────────────────────────

/** What a hole carries to the screens once its course's distances are on it. */
export type HoleDistances = {
  distances?: Record<string, number | null>
  distance_unit?: DistanceUnit
}

/** The course's distances laid onto its holes, so they travel together. */
export function withDistances<H extends { hole_number: number }>(holes: H[], raw: unknown): (H & HoleDistances)[] {
  const d = parseDistances(raw)
  if (!d) return holes
  return holes.map(h => ({
    ...h,
    distance_unit: d.unit,
    distances: Object.fromEntries(Object.entries(d.tees).map(([tee, row]) => [tee, row[h.hole_number - 1] ?? null])),
  }))
}

export type Distance = { value: number; unit: DistanceUnit }

/** This hole off this tee, or null. The old columns only speak for a tee with nothing newer. */
export function distanceOf(hole: HoleDistances, teeName: string): Distance | null {
  const key = teeKey(teeName)
  if (hole.distances && key in hole.distances) {
    const value = hole.distances[key]
    return value !== null && hole.distance_unit ? { value, unit: hole.distance_unit } : null
  }
  const old = (hole as Record<string, unknown>)[`yardage_${key}`]
  return typeof old === 'number' && old > 0 ? { value: old, unit: 'yd' } : null
}

/** The holes added up, or null where one is missing — half a nine is not its length. */
export function distanceTotal(holes: HoleDistances[], teeName: string): number | null {
  let total = 0
  for (const h of holes) {
    const d = distanceOf(h, teeName)
    if (!d) return null
    total += d.value
  }
  return holes.length > 0 ? total : null
}

/** The unit this tee's figures are in; yards where it has none. */
export function unitFor(holes: HoleDistances[], teeName: string): DistanceUnit {
  for (const h of holes) {
    const d = distanceOf(h, teeName)
    if (d) return d.unit
  }
  return 'yd'
}
