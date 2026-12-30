// Keeping the phone on the line while a card is read.
//
// An iPhone hangs up on any request that sends nothing back for 60 seconds,
// and reading a dense card can take longer than that — so the answer was
// being written for a phone that had already gone (30 Dec 2026). A blank
// line goes out at once and every few seconds until the answer is ready.
// JSON ignores blank space in front of it, so the phone reads the answer
// exactly as it would have.
//
// The status is sent with the first blank line, before the outcome is known,
// so it is always 200: `ok` in the body is what says how it went.

export const STILL_READING_EVERY_MS = 5_000

export function stillReading(answer: Promise<unknown>, everyMs = STILL_READING_EVERY_MS): Response {
  const encoder = new TextEncoder()
  let timer: ReturnType<typeof setInterval> | undefined
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      // A phone that has gone closes the stream: nothing left to tell it.
      const send = (text: string) => {
        try { controller.enqueue(encoder.encode(text)) } catch { clearInterval(timer) }
      }
      send('\n')
      timer = setInterval(() => send('\n'), everyMs)
      let text: string
      try {
        text = JSON.stringify(await answer)
      } catch (e) {
        console.error('card-check answer failed:', e)
        text = JSON.stringify({ ok: false, reason: 'error', message: 'Could not check the card — try again.' })
      }
      clearInterval(timer)
      send(text)
      try { controller.close() } catch { /* already gone */ }
    },
    cancel() { clearInterval(timer) },
  })
  return new Response(body, {
    headers: {
      // Not application/json: that is compressed on the way, which can hold
      // the blank lines back until there is enough to squeeze.
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
