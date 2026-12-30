import { foursomesPairs } from '@/lib/partnerships'
import { withDistances } from '@/lib/distances'
import { intoClub } from '@/app/golf/[root]/[tripCode]/kind'
import { fetchMemberships } from '@/lib/teamMembers'
import { notFound, redirect } from 'next/navigation'
import { overallOf, sessionBoardFor } from '@/lib/sessions'
import { eventReader } from '@/lib/eventReader'
import { boardsForTrip } from '@/lib/leaderboardsCompat'
import { allowanceCycle } from '@/lib/handicapAllowance'
import { tripQuotaScale } from '@/lib/leaderboards'
import { allowsParticipant } from '@/lib/eventPermissions'
import CourseDashboardClient from '@/app/scoring/[slug]/CourseDashboardClient'
import TripHeader from '@/app/components/TripHeader'
import { HEADER_H } from '@/app/components/headerMetrics'
import { TABBAR_SPACE } from '@/app/components/tabbarMetrics'
import { courseLabel } from '@/lib/courseDirectory'
import { isEvent } from '@/lib/eventHub'
import { hasTags, picksFrom, resolvePlayerColour } from '@/lib/playerColours'
import { tripHomeAt } from '@/lib/tripPaths'

export const dynamic = 'force-dynamic'

export default async function TripCoursePage({
  params,
}: {
  params: Promise<{ root: string; tripCode: string; roundNumber: string }>
}) {
  const { root, tripCode, roundNumber } = await params
  // D284: a club competition's screens live inside its club.
  await intoClub(root, tripCode, `scoring/${roundNumber}`)
  const db = eventReader(tripCode)
  const tripHome = tripHomeAt(root, tripCode)
  const roundNum = parseInt(roundNumber)
  if (isNaN(roundNum)) notFound()

  // The trip and its rounds in one request rather than two, one after the
  // other — PostgREST does the join, and on a bad connection the wait that
  // removes is a whole round trip. `CourseDashboardClient` needs every round
  // of the trip (the activate step offers them), so this is the same data as
  // before, arriving with the trip instead of after it.
  const { data: trip } = await db
    .from('trips')
    .select('*, rounds(id, round_number, status, courses(id, name))')
    .eq('trip_code', tripCode)
    .order('round_number', { referencedTable: 'rounds' })
    .single()
  if (!trip) notFound()

  // The handicaps this card has to be able to show. A group can be playing for
  // a four-ball at 85% and a singles board at 95% off the one scorecard, so
  // the number beside a player's name is not one number — see
  // lib/handicapAllowance.ts.
  const boards = boardsForTrip(trip as never)

  const allRounds = (trip.rounds ?? []) as {
    id: string; round_number: number; status: string
    courses: { id: string; name: string } | null
  }[]

  const thisRound = allRounds.find(r => r.round_number === roundNum)
  if (!thisRound || !(thisRound.courses as any)?.id) notFound()

  // A Matches session has no stroke scorecard: each match has its own card,
  // reached from the Scoring tab's list of them. Any door that still lands
  // here — an old link, a bookmark — is sent there (Ross, 10 Nov 2026).
  if (overallOf(boards) && sessionBoardFor(boards, thisRound.id)?.competition === 'matches') {
    redirect(`${tripHome}/scoring`)
  }

  // This round's own allowances, where a league's round sets one (its gear
  // on the Scoring tab) — the card shows what the boards will score it off.
  const allowances = allowanceCycle(boards, thisRound.id)

  const courseId = (thisRound.courses as any).id as string

  // Stroke foursomes on this round (D88): its pairs, so the card shows each
  // as one entry. Asked only of a round a foursomes board governs.
  const pairs = boards.some(b => b.teamFormat === 'foursomes')
    ? foursomesPairs(boards, thisRound.id, await fetchMemberships(trip.id, db)
        .catch(() => [] as Awaited<ReturnType<typeof fetchMemberships>>))
    : []

  // An event's players may carry their own colour (lib/playerColours.ts);
  // a trip's dots are its teams', and asks for nothing more.
  const event = isEvent((trip as { kind?: unknown }).kind)

  const [playersRes, holesRes, teesRes, hcpsRes, nicknamesRes, picksRes, teamsRes, teeColoursRes, distancesRes] = await Promise.all([
    db
      .from('players')
      .select('id, name, role, handicap, gender, is_composite, teams(name, color)')
      .eq('trip_id', trip.id)
      .order('name'),
    db
      .from('holes')
      .select(
        'id, hole_number, par, stroke_index, course_id, par_ladies, stroke_index_ladies, ' +
        'yardage_black, yardage_blue, yardage_white, yardage_red, ' +
        'yardage_sandstone, yardage_slate, yardage_granite, yardage_claret'
      )
      .eq('course_id', courseId)
      .order('hole_number'),
    db
      .from('tees')
      .select('id, course_id, name, gender, par, course_rating, slope')
      .eq('course_id', courseId),
    // This round's handicaps, not the trip's.
    //
    // It asked for every round of the trip — a week for sixteen players is a
    // hundred-odd rows, all but a sixth of them unreadable by anything on
    // this screen. Every consumer filters to `liveRound.round_id` before it
    // uses one: the scoring flow, the live board, the card. Scoped here
    // instead, so the rows that arrive are the rows that get read.
    db
      .from('round_handicaps')
      .select('round_id, player_id, playing_handicap, tee_id')
      .eq('round_id', thisRound.id),
    // Leaderboard nicknames for the in-play panel, on their own and
    // fail-soft: naming the column in the players select would fail this
    // whole screen on a database that has not run migration 047.
    db.from('players').select('id, nickname').eq('trip_id', trip.id),
    // An event's own colours, on their own and fail-soft (migration 063),
    // and its teams — whether it has sides decides whether a pick counts.
    event
      ? db.from('players').select('id, colour').eq('trip_id', trip.id)
      : Promise.resolve({ data: null }),
    event
      ? db.from('teams').select('id, name, team_set').eq('trip_id', trip.id)
      : Promise.resolve({ data: null }),
    // Each tee's marker colour (migration 075), on its own and fail-soft:
    // before 075 is pasted the dots fall back to the tee's name.
    db.from('tees').select('id, colour').eq('course_id', courseId),
    // The course's distances (migration 110), the same way: before it is
    // pasted the card shows the old yards, where a course has any.
    db.from('courses').select('distances').eq('id', courseId).maybeSingle(),
  ])
  const holes = withDistances(
    (holesRes.data ?? []) as unknown as { hole_number: number }[],
    (distancesRes.data as { distances?: unknown } | null)?.distances,
  )
  const teeColour = new Map(((teeColoursRes.error ? null : teeColoursRes.data) ?? [])
    .map(r => [(r as { id: string }).id, (r as { colour: string | null }).colour]))
  const tees = (teesRes.data ?? []).map(t => ({ ...t, colour: teeColour.get((t as { id: string }).id) ?? null }))

  // Merged in code, never in the select — the panel reads `player.nickname`
  // and pre-047 it is simply null everywhere.
  const nickById = new Map(
    ((nicknamesRes.data ?? []) as { id: string; nickname: string | null }[])
      .map(r => [r.id, r.nickname]),
  )
  const picks = picksFrom(picksRes.data as { id: string; colour?: string | null }[] | null)
  const tagsOn = hasTags((teamsRes.data ?? []) as { id: string; name: string; team_set?: string | null }[])
  const players = (playersRes.data ?? []).map(p => ({
    ...p, nickname: nickById.get(p.id) ?? null,
    ...(event ? {
      colour: resolvePlayerColour(tagsOn, (p.teams as { color?: string | null } | null)?.color, picks.get(p.id)),
    } : {}),
  }))

  // A club competition's card leads back to the competition's Scoring,
  // inside its club (stage (d2); D284 — the card is drawn there too, so
  // `tripHome` is the competition's club address).
  const competitionBack = (trip as { competition?: string | null }).competition === 'club'
    ? `${tripHome}/scoring` : null

  return (
    // The mark is the way back from a scorecard, and the bar is the way
    // anywhere else. Score entry used to be the one screen without it — the
    // bottom of it is the last row of a scorecard, and a nav bar under that
    // reads as a mis-tap waiting to happen — but a screen the app's own
    // navigation abandons is worse, so the room for it is reserved inside the
    // card's height instead. The Next button comes to rest just above the bar
    // rather than beneath it.
    <div className="min-h-dvh paper page-enter">
      <TripHeader backTo={competitionBack ?? tripHome} title="scoring" />
      <CourseDashboardClient
        competition={competitionBack !== null}
        courseName={courseLabel((thisRound.courses as any).name)}
        courseId={courseId}
        players={players as any}
        rounds={(allRounds ?? []) as any}
        holes={holes as any}
        tees={tees as any}
        roundHandicaps={hcpsRes.data ?? []}
        backHref={competitionBack ?? `${tripHome}/scoring`}
        roundId={thisRound.id}
        // For the card check on the pick-player screen: a correction re-scores
        // this trip's committed cards on this course, and nothing outside it.
        tripCode={tripCode}
        event={event}
        // The trip came down as select('*'), so kind and permissions ride
        // free and fail soft — absent columns simply read as a trip with
        // open access (lib/eventPermissions.ts).
        allowScoreEdits={allowsParticipant(
          (trip as { kind?: unknown }).kind,
          (trip as { event_permissions?: unknown }).event_permissions,
          'edit_scores',
        )}
        allowances={allowances.steps}
        allowanceStart={allowances.startIndex}
        // The live panel only offers its Quota tab when one of this trip's
        // boards is actually scoring it.
        // The scale rather than a yes/no: whether the Quota tab appears and
        // what it counts are the same answer, and two props could disagree.
        quotaScale={boards.some(b => b.competition === 'league' && b.scoring === 'quota')
          ? tripQuotaScale(boards)
          : null}
        // Off unless this trip asked for it. The legacy `/scoring/[slug]`
        // route passes nothing and so gets the default, which is the
        // scorecard exactly as it has always been.
        trackStats={trip.track_stats === true}
        pairs={pairs}
        // TripHeader above is sticky too. Without this the scoring shell's own
        // header sticks to the same place and, being the lower z-index, ends
        // up behind it.
        stickyTop={HEADER_H}
        bottomInset={TABBAR_SPACE}
      />
    </div>
  )
}
