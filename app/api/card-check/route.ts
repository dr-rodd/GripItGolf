import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createAdminClient } from '@/lib/supabase-admin'
import {
  CARD_SCHEMA, HOLE_COLUMNS, diffCard, diffIsEmpty, newCourseRows, teeColourFills,
  type StoredHole, type StoredTee,
} from '@/lib/cardCheck'
import { distanceOffer, parseDistances } from '@/lib/distances'
import { readCard, type AskClaude, type MediaType } from './readCard'
import { stillReading } from './stillReading'

// A photograph of the real scorecard, checked against the course record.
//
// `lib/cardCheck.ts` decides everything — what an extraction must look like,
// whether it can be trusted, which stored numbers it disputes. This file
// receives the photo, asks Claude to read it, and runs those decisions.
// Writing happens in ./apply, and only after the person has seen the
// difference and said yes.
//
// The photo goes to the Claude API and nowhere else. A check that finds no
// differences writes nothing to the card — but it does mark the course
// `card_verified`, because a photo that matches the record exactly is the
// strongest confirmation there is.
//
// A course with no holes at all — a user-added course, waiting on its first
// card — cannot be diffed. There the trusted extraction is offered back as
// a whole new card, and ./apply writes it after the person says yes.

export const dynamic = 'force-dynamic'
// Reading a dense scorecard takes real thought, and a first look that does
// not add up gets a second. At 60 seconds Vercel could cut off a careful
// reading, and the phone was told only to try again.
export const maxDuration = 180

/** Give up while there is still time to say so in words. */
const READ_DEADLINE_MS = 165_000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const MEDIA_TYPES: readonly MediaType[] = ['image/jpeg', 'image/png', 'image/webp']

/** ~6 MB of base64 — far above what the client's downscale produces. */
const MAX_IMAGE_CHARS = 8_000_000

export async function POST(req: NextRequest) {
  // Whatever breaks, the answer says so in words — an uncaught throw is a
  // 500 with an empty body, indistinguishable on a phone from no route at
  // all. Same rule as the weather route, for the same reason.
  return stillReading(handle(req).then(r => r.json()).catch(e => {
    const why = e instanceof Error ? e.message : String(e)
    console.error('card-check route threw:', e)
    return { ok: false, reason: 'error', message: `Could not check the card — try again. (${why})` }
  }))
}

async function handle(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    { courseId?: string; image?: string; mediaType?: string } | null

  const courseId = body?.courseId ?? ''
  const image = body?.image ?? ''
  const mediaType = body?.mediaType ?? ''

  if (!UUID.test(courseId)) {
    return NextResponse.json({ ok: false, reason: 'bad-request', message: 'A course id is required.' }, { status: 400 })
  }
  if (!image || typeof image !== 'string' || image.length > MAX_IMAGE_CHARS) {
    return NextResponse.json({ ok: false, reason: 'bad-request', message: 'The photo could not be read — try again.' }, { status: 400 })
  }
  if (!MEDIA_TYPES.includes(mediaType as MediaType)) {
    return NextResponse.json({ ok: false, reason: 'bad-request', message: 'That image type is not supported — use a photo.' }, { status: 400 })
  }

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    // A missing key is a deployment gap, not a user mistake — say which.
    return NextResponse.json({
      ok: false, reason: 'not-configured',
      message: 'Card check is not set up yet — the site needs its ANTHROPIC_API_KEY.',
    })
  }

  const supabaseAdmin = createAdminClient()

  const { data: course, error: courseError } = await supabaseAdmin
    .from('courses')
    .select('id, name, card_verified')
    .eq('id', courseId)
    .maybeSingle()
  if (courseError) {
    console.error('card-check course query failed:', courseError)
    return NextResponse.json({ ok: false, reason: 'error', message: 'Could not read the course — try again.' })
  }
  if (!course) {
    return NextResponse.json({ ok: false, reason: 'no-course', message: 'No such course.' }, { status: 404 })
  }

  const [holesRes, teesRes, colourRes, distancesRes] = await Promise.all([
    supabaseAdmin.from('holes').select(HOLE_COLUMNS).eq('course_id', courseId).order('hole_number'),
    supabaseAdmin.from('tees').select('id, course_id, name, gender, par, course_rating, slope').eq('course_id', courseId),
    // Each tee's colour (migration 075) in a query of its own: before 075
    // is pasted it fails, and the check simply offers no colours.
    supabaseAdmin.from('tees').select('id, colour').eq('course_id', courseId),
    // The distances (migration 110), the same way: before it, none offered.
    supabaseAdmin.from('courses').select('distances').eq('id', courseId).maybeSingle(),
  ])
  if (holesRes.error || teesRes.error) {
    console.error('card-check card query failed:', holesRes.error ?? teesRes.error)
    return NextResponse.json({ ok: false, reason: 'error', message: 'Could not read the course card — try again.' })
  }

  const storedHoles = (holesRes.data ?? []) as unknown as StoredHole[]
  const colourOf = new Map(((colourRes.error ? null : colourRes.data) ?? [])
    .map(r => [(r as { id: string }).id, (r as { colour: string | null }).colour]))
  const storedTees = ((teesRes.data ?? []) as unknown as StoredTee[])
    .map(t => ({ ...t, colour: colourOf.get(t.id) ?? null }))

  // ── Ask Claude to read the photo ──
  const client = new Anthropic({ apiKey, maxRetries: 1 })
  const deadline = AbortSignal.timeout(READ_DEADLINE_MS)
  const ask: AskClaude = async (messages, effort) => {
    const asked = Date.now()
    const response = await client.messages.stream({
      model: 'claude-opus-5-6',
      // Shared with the thinking: a card of five tees is a long answer.
      max_tokens: 32000,
      output_config: {
        effort,
        format: { type: 'json_schema', schema: CARD_SCHEMA as unknown as Record<string, unknown> },
      },
      messages,
    }, { signal: deadline }).finalMessage()
    console.log(`card-check look (${effort}): ${response.stop_reason}, ${Date.now() - asked}ms, ${response.usage.output_tokens} tokens`)
    return response
  }

  let reading
  try {
    reading = await readCard(image, mediaType as MediaType, ask)
  } catch (e) {
    if (!deadline.aborted) throw e
    console.error('card-check ran out of time')
    return NextResponse.json({
      ok: false, reason: 'timeout',
      message: 'Reading the card took too long — try again, with the card filling the photo.',
    })
  }
  if (!reading.ok) {
    console.error(`card-check refused a photo of ${course.name} after ${reading.looks} look(s):`, reading.message, reading.problems)
    return NextResponse.json({
      ok: false, reason: reading.reason, message: reading.message, problems: reading.problems,
    })
  }
  const { card } = reading
  const distances = distancesRes.error ? null : distanceOffer(
    card.distances ?? null, parseDistances((distancesRes.data as { distances?: unknown } | null)?.distances),
  )

  // ── No card yet: the photo becomes the record, once confirmed ──
  if (storedHoles.length === 0) {
    return NextResponse.json({
      ok: true,
      mode: 'create',
      courseName: course.name,
      readCourseName: card.courseName,
      // Without 075 there is nowhere to keep a colour: the new tees go in without one.
      newCard: colourRes.error
        ? (({ tees, ...rest }) => ({ ...rest, tees: tees.map(({ colour: _c, ...t }) => t) }))(newCourseRows(card))
        : newCourseRows(card),
      distances,
    })
  }

  const diff = diffCard(card, storedHoles, storedTees)
  // Stored tees with no colour that the photo suggests one for — offered
  // beside the diff, written only on a yes (Ross, 11 Nov 2026).
  const teeColours = colourRes.error ? [] : teeColourFills(card, storedTees)

  // A photo that agrees with the record on every figure is the confirmation
  // this flag exists for. Best-effort: a failed write here costs the badge,
  // not the check.
  if (diffIsEmpty(diff) && course.card_verified === false) {
    const { error: verifyError } = await supabaseAdmin
      .from('courses')
      .update({ card_verified: true })
      .eq('id', courseId)
    if (verifyError) console.error('card-check verify flag failed:', verifyError)
  }

  return NextResponse.json({
    ok: true,
    courseName: course.name,
    readCourseName: card.courseName,
    diff,
    teeColours,
    distances,
  })
}
