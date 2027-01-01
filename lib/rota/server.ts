// What every /rota address does, on an injected store, so scripts/test-rota.ts
// runs the same code against a stand-in. The route files in app/rota are
// plumbing; lib/rota/store.ts is the real store.
//
// The private link is the only protection on a registrar's page and feed, so
// both answer a made-up, reset or mistyped one with the same 404. Nothing
// here logs an address.

import { createHash, randomBytes } from 'crypto'
import { irishToday } from '@/lib/clubs'
import { openJson, sealJson } from '@/lib/signedState'
import { adminHome, cardsPage, messagePage, previewPage, problemsPage, signInPage, type LinkRow, type VersionRow } from './adminPage'
import { buildFeed } from './ical'
import { parseRota, readNames } from './parse'
import { personalManifest, personalPage, phoneOf } from './personalPage'
import { groupMessage, rotaWarnings, type Rota } from './rota'
import { MAX_UPLOAD_BYTES, WorkbookError, readFirstSheet } from './xlsx'

export interface Live { id: string; previousId: string | null; since: string; rota: Rota }

export interface RotaStore {
  live(): Promise<Live | null>
  version(id: string): Promise<{ rota: Rota; published: boolean } | null>
  versions(): Promise<{ id: string; publishedAt: string; issuedTo: string }[]>
  saveDraft(rota: Rota, now: Date): Promise<string>
  /** Makes a version live, only if `base` is still the live one. False when it is not. */
  goLive(id: string, base: string | null, now: Date): Promise<boolean>
  nameByToken(token: string): Promise<string | null>
  links(): Promise<Map<string, string>>
  /** Adds links for the names without one, leaving the rest alone. */
  addLinks(links: { name: string; token: string }[]): Promise<void>
  setLink(name: string, token: string): Promise<void>
  deleteAll(): Promise<void>
}

export interface RotaDeps {
  store: RotaStore
  env: { ROTA_ADMINS?: string; ROTA_NAMES?: string; ROTA_SECRET?: string }
  /** Where links point: greendot.live, or a preview's own address. */
  origin: string
  secure: boolean
  now: Date
  signIn(identifier: string, password: string, address: string): Promise<{ userId: string } | { error: string; status: number }>
  /** An account's confirmed email as it stands now, null when there is none. */
  emailOf(userId: string): Promise<string | null>
}

// ─── Answers ───────────────────────────────────────────────────

const BASE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

const newNonce = () => randomBytes(16).toString('base64')

function htmlAnswer(body: string, nonce: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      ...headers,
    },
  })
}

const seeOther = (path: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 303, headers: { ...BASE_HEADERS, 'Cache-Control': 'no-store', Location: path, ...headers } })

export function notFound(): Response {
  const nonce = newNonce()
  return htmlAnswer(messagePage(nonce, 'Page not found', 'This link doesn’t work. If you had a rota link, it may have been replaced. Ask for a new one.'), nonce, 404)
}

/** Any fault, without the address it happened at. */
export async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run()
  } catch (e) {
    console.error('rota failed:', e instanceof Error ? e.message : 'unknown')
    const nonce = newNonce()
    return htmlAnswer(messagePage(nonce, 'Could not load the rota', 'Try again in a minute.'), nonce, 503)
  }
}

// ─── A registrar's own ─────────────────────────────────────────

/** 160 random bits, in hex so no chat app trims a trailing dash off the link. */
export const newToken = () => randomBytes(20).toString('hex')
const TOKEN = /^[0-9a-f]{40}$/

const nameFor = async (d: RotaDeps, token: string) => (TOKEN.test(token) ? d.store.nameByToken(token) : null)

export async function feed(req: Request, d: RotaDeps, file: string): Promise<Response> {
  const token = file.endsWith('.ics') ? file.slice(0, -4) : ''
  const name = await nameFor(d, token)
  if (!name) return notFound()
  const live = await d.store.live()
  const since = live ? new Date(live.since) : new Date(0)
  const body = buildFeed(live?.rota ?? null, live ? live.rota.names.indexOf(name) : -1, since)
  const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`
  const modified = new Date(Math.floor(since.getTime() / 1000) * 1000)
  const headers = {
    ...BASE_HEADERS, ETag: etag, 'Last-Modified': modified.toUTCString(),
    // Never a shared copy: a reset link must stop working at once.
    'Cache-Control': 'private, max-age=300, must-revalidate',
  }
  const match = req.headers.get('if-none-match')
  const ifSince = req.headers.get('if-modified-since')
  const same = match
    ? match.split(',').some(t => t.trim().replace(/^W\//, '') === etag || t.trim() === '*')
    : !!ifSince && Date.parse(ifSince) >= modified.getTime()
  if (same) return new Response(null, { status: 304, headers })
  return new Response(body, {
    headers: { ...headers, 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="cardio-rota.ics"' },
  })
}

export async function personal(req: Request, d: RotaDeps, token: string): Promise<Response> {
  const name = await nameFor(d, token)
  if (!name) return notFound()
  const live = await d.store.live()
  const nonce = newNonce()
  return htmlAnswer(personalPage({
    rota: live?.rota ?? null, name, today: irishToday(d.now), publishedOn: live ? irishToday(new Date(live.since)) : null,
    feedUrl: `${d.origin}/rota/c/${token}.ics`, manifestPath: `/rota/p/${token}/manifest.webmanifest`,
    phone: phoneOf(req.headers.get('user-agent')), nonce,
  }), nonce)
}

export async function manifest(d: RotaDeps, token: string): Promise<Response> {
  if (!await nameFor(d, token)) return notFound()
  return new Response(JSON.stringify(personalManifest(token)), {
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/manifest+json', 'Cache-Control': 'private, no-store' },
  })
}

// ─── Admin ─────────────────────────────────────────────────────

const COOKIE = 'rota_admin'
const SESSION_MS = 12 * 60 * 60 * 1000
const NOT_SET_UP = 'The rota isn’t set up on this site yet. ROTA_ADMINS, ROTA_NAMES and ROTA_SECRET (32 characters or more) are all needed.'

const emails = (raw: string | undefined) => (raw ?? '').split(',').map(e => e.trim().toLowerCase()).filter(e => e.includes('@'))

interface Setup { admins: string[]; names: string[]; secret: string }
function setupOf(d: RotaDeps): Setup | null {
  const admins = emails(d.env.ROTA_ADMINS), names = readNames(d.env.ROTA_NAMES), secret = d.env.ROTA_SECRET ?? ''
  return admins.length && names && secret.length >= 32 ? { admins, names, secret: `${secret}:rota-admin` } : null
}

const allowed = async (d: RotaDeps, s: Setup, userId: string) => {
  const email = await d.emailOf(userId)
  return !!email && s.admins.includes(email.toLowerCase())
}

/** The admin behind a request — the cookie's account, its email asked for and held against the list every time. */
async function adminOf(req: Request, d: RotaDeps, s: Setup): Promise<boolean> {
  const raw = (req.headers.get('cookie') ?? '').split(';').map(c => c.trim()).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const v = openJson(raw, s.secret) as { u?: unknown; e?: unknown } | null
  if (!v || typeof v.u !== 'string' || typeof v.e !== 'number' || v.e < d.now.getTime()) return false
  return allowed(d, s, v.u)
}

const cookie = (d: RotaDeps, value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/rota/admin; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${d.secure ? '; Secure' : ''}`

/** A form sent from anywhere but these pages. */
function foreign(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site')
  if (site) return site !== 'same-origin'
  const origin = req.headers.get('origin')
  if (!origin) return true
  try { return new URL(origin).host !== (req.headers.get('host') ?? new URL(req.url).host) } catch { return true }
}

/** Every admin address comes through here: set up, signed in, on the list, and sent from our own page. */
async function asAdmin(req: Request, d: RotaDeps, run: (s: Setup) => Promise<Response>): Promise<Response> {
  const nonce = newNonce()
  const s = setupOf(d)
  if (!s) return htmlAnswer(messagePage(nonce, 'Rota admin', NOT_SET_UP), nonce, 503)
  if (req.method !== 'GET' && foreign(req)) return htmlAnswer(messagePage(nonce, 'Rota admin', 'That didn’t come from this page. Go back and try again.', '/rota/admin'), nonce, 403)
  if (!await adminOf(req, d, s)) return htmlAnswer(signInPage(nonce), nonce, 401)
  return run(s)
}

const fieldOf = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' ? v : '' }

export async function signIn(req: Request, d: RotaDeps, address: string): Promise<Response> {
  const nonce = newNonce()
  const s = setupOf(d)
  if (!s) return htmlAnswer(messagePage(nonce, 'Rota admin', NOT_SET_UP), nonce, 503)
  if (foreign(req)) return htmlAnswer(signInPage(nonce, 'Try signing in again.'), nonce, 403)
  const form = await req.formData()
  const out = await d.signIn(fieldOf(form, 'identifier'), fieldOf(form, 'password'), address)
  if ('error' in out) return htmlAnswer(signInPage(nonce, out.error), nonce, out.status)
  if (!await allowed(d, s, out.userId)) return htmlAnswer(signInPage(nonce, 'This account can’t open the rota admin.'), nonce, 403)
  const value = sealJson({ u: out.userId, e: d.now.getTime() + SESSION_MS }, s.secret)
  return seeOther('/rota/admin', { 'Set-Cookie': cookie(d, value, SESSION_MS / 1000) })
}

const linkRows = async (d: RotaDeps, s: Setup): Promise<LinkRow[]> => {
  const tokens = await d.store.links()
  return s.names.map(name => ({ name, url: tokens.has(name) ? `${d.origin}/rota/p/${tokens.get(name)}` : null }))
}

const NOTICES: Record<string, string> = {
  published: 'Published. Everyone’s page shows it now, and calendars will follow.',
  back: 'The earlier version is live again.',
  link: 'Done. Any old link has stopped working.',
  deleted: 'All rota data has been deleted.',
}

export const adminGet = (req: Request, d: RotaDeps) => asAdmin(req, d, async s => {
  const q = new URL(req.url).searchParams
  const nonce = newNonce()
  const live = await d.store.live()
  const draftId = q.get('draft')
  if (draftId) {
    const draft = await d.store.version(draftId)
    if (!draft || draft.published) return seeOther('/rota/admin')
    return htmlAnswer(previewPage({
      nonce, draft: draft.rota, live: live?.rota ?? null, draftId, liveId: live?.id ?? null,
      warnings: rotaWarnings(draft.rota, irishToday(d.now)), notes: q.getAll('note').slice(0, 20), stale: q.has('stale'),
    }), nonce)
  }
  const [versions, links, previous] = await Promise.all([
    d.store.versions(), linkRows(d, s), live?.previousId ? d.store.version(live.previousId) : null,
  ])
  return htmlAnswer(await adminHome({
    nonce, live: live?.rota ?? null, liveId: live?.id ?? null, links, notice: NOTICES[q.get('done') ?? ''],
    versions: versions.map((v): VersionRow => ({ ...v, live: v.id === live?.id })),
    message: live && groupMessage(previous?.rota ?? null, live.rota, irishToday(new Date(live.since))),
  }), nonce)
})

export const adminCards = (req: Request, d: RotaDeps) => asAdmin(req, d, async s => {
  const nonce = newNonce()
  return htmlAnswer(await cardsPage(nonce, await linkRows(d, s)), nonce)
})

export const upload = (req: Request, d: RotaDeps) => asAdmin(req, d, async s => {
  const nonce = newNonce()
  const refuse = (problems: string[]) => htmlAnswer(problemsPage(nonce, problems), nonce, 422)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES + 10_000) return refuse(['This file is too big. The limit is 3 MB.'])
  const file = (await req.formData()).get('file')
  if (!file || typeof file === 'string' || file.size === 0) return refuse(['Choose the rota workbook first.'])
  if (!/\.xlsx$/i.test(file.name)) return refuse(['This isn’t an .xlsx file.'])
  if (file.size > MAX_UPLOAD_BYTES) return refuse(['This file is too big. The limit is 3 MB.'])
  let parsed
  try {
    parsed = parseRota(readFirstSheet(Buffer.from(await file.arrayBuffer())), s.names)
  } catch (e) {
    if (e instanceof WorkbookError) return refuse([e.message])
    throw e
  }
  if (!parsed.ok) return refuse(parsed.problems)
  const id = await d.store.saveDraft(parsed.rota, d.now)
  const q = new URLSearchParams([['draft', id], ...parsed.notes.slice(0, 20).map(n => ['note', n])])
  return seeOther(`/rota/admin?${q}`)
})

export const act = (req: Request, d: RotaDeps) => asAdmin(req, d, async s => {
  const form = await req.formData()
  const id = fieldOf(form, 'version'), base = fieldOf(form, 'base') || null
  switch (fieldOf(form, 'do')) {
    case 'sign-out':
      return seeOther('/rota/admin', { 'Set-Cookie': cookie(d, '', 0) })
    case 'publish': {
      const draft = await d.store.version(id)
      if (!draft || draft.published) return seeOther('/rota/admin')
      if (!await d.store.goLive(id, base, d.now)) return seeOther(`/rota/admin?draft=${encodeURIComponent(id)}&stale=1`)
      await d.store.addLinks(draft.rota.names.map(name => ({ name, token: newToken() })))
      return seeOther('/rota/admin?done=published')
    }
    case 'rollback': {
      const v = await d.store.version(id)
      if (!v?.published || !await d.store.goLive(id, base, d.now)) return seeOther('/rota/admin')
      return seeOther('/rota/admin?done=back')
    }
    case 'reset': {
      const name = fieldOf(form, 'name')
      if (!s.names.includes(name)) return seeOther('/rota/admin')
      await d.store.setLink(name, newToken())
      return seeOther('/rota/admin?done=link')
    }
    case 'delete-all':
      if (fieldOf(form, 'sure').trim() !== 'DELETE') {
        const nonce = newNonce()
        return htmlAnswer(messagePage(nonce, 'Nothing was deleted', 'Type DELETE in capitals to confirm.', '/rota/admin'), nonce, 400)
      }
      await d.store.deleteAll()
      return seeOther('/rota/admin?done=deleted')
  }
  return seeOther('/rota/admin')
})
