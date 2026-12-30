import type Anthropic from '@anthropic-ai/sdk'
import {
  EXTRACTION_PROMPT, normalizeCard, validateCard, secondLookPrompt, type ExtractedCard,
} from '@/lib/cardCheck'

// Reading one photo: a first look, then, if the figures do not hold
// together, a second look told exactly what was wrong. Asking Claude is
// handed in, so test:card-check runs this without a key or a photo.

export type MediaType = 'image/jpeg' | 'image/png' | 'image/webp'

/** One question to Claude: the conversation so far, and how hard to think. */
export type AskClaude = (
  messages: Anthropic.MessageParam[], effort: 'medium' | 'high',
) => Promise<Pick<Anthropic.Message, 'stop_reason' | 'content'>>

export type CardReading =
  | { ok: true; card: ExtractedCard; looks: number }
  | { ok: false; reason: 'unreadable' | 'unclear'; message: string; problems: string[]; looks: number }

/** A second look starts only while there is time left to finish it. */
export const SECOND_LOOK_BY_MS = 80_000

export async function readCard(
  image: string, mediaType: MediaType, ask: AskClaude, now: () => number = Date.now,
): Promise<CardReading> {
  const started = now()
  const messages: Anthropic.MessageParam[] = [{
    role: 'user',
    content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
      { type: 'text', text: EXTRACTION_PROMPT },
    ],
  }]

  const first = await ask(messages, 'medium')
  const reading = judge(first, 1)
  // A refusal or an answer that ran out of room would only do so again.
  const hopeless = first.stop_reason === 'refusal' || first.stop_reason === 'max_tokens'
  if (reading.ok || hopeless || now() - started > SECOND_LOOK_BY_MS) return reading

  // A finished answer that failed is handed back with its faults. One that
  // never finished has nothing worth handing back: the photo is asked afresh.
  if (first.stop_reason === 'end_turn' && reading.problems.length > 0) {
    messages.push(
      { role: 'assistant', content: first.content },
      { role: 'user', content: secondLookPrompt(reading.problems) },
    )
  }
  try {
    return judge(await ask(messages, 'high'), 2)
  } catch (e) {
    // The first look's reasons say more than "it timed out".
    console.error('card-check second look failed:', e)
    return reading
  }
}

function judge(response: Awaited<ReturnType<AskClaude>>, looks: number): CardReading {
  const unreadable = (message: string): CardReading =>
    ({ ok: false, reason: 'unreadable', message, problems: [], looks })

  if (response.stop_reason === 'refusal') {
    return unreadable('That photo could not be read as a scorecard — try another.')
  }
  // max_tokens, or an answer that never fitted the schema: never half-trusted.
  if (response.stop_reason !== 'end_turn') {
    return unreadable('The card could not be read in full — try a clearer photo.')
  }

  let card: ExtractedCard
  try {
    const text = response.content.find(b => b.type === 'text')?.text ?? ''
    card = normalizeCard(JSON.parse(text))
  } catch {
    return unreadable('The card could not be read from that photo — try again.')
  }

  const problems = validateCard(card)
  // A misread never reaches the diff: a wrong index offered for writing is
  // exactly the mid-trip headache this feature exists to end.
  return problems.length === 0
    ? { ok: true, card, looks }
    : {
        ok: false, reason: 'unclear', problems, looks,
        message: 'The photo could not be read confidently enough to trust.',
      }
}
