// The rota's tables (migration 111), on the service role. Server only: no
// phone can read or write them.

import { createClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase-admin'
import { runAccount } from '@/app/api/account/account'
import { accountStore } from '@/app/api/account/store'
import type { Rota } from './rota'
import type { RotaDeps, RotaStore } from './server'

type Db = ReturnType<typeof createAdminClient>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A Supabase answer, or a throw that names the table and nothing in it. */
function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`${what} (${r.error.code ?? 'no code'})`)
  return r.data
}

export function rotaStore(db: Db): RotaStore {
  return {
    async live() {
      const s = must('rota_state', await db.from('rota_state').select('live_version, previous_version, live_since').eq('id', 1).maybeSingle())
      if (!s?.live_version) return null
      const v = must('rota_versions', await db.from('rota_versions').select('data').eq('id', s.live_version).single())
      return v && { id: s.live_version, previousId: s.previous_version, since: s.live_since, rota: v.data as Rota }
    },
    async version(id) {
      if (!UUID.test(id)) return null
      const v = must('rota_versions', await db.from('rota_versions').select('data, published_at').eq('id', id).maybeSingle())
      return v && { rota: v.data as Rota, published: !!v.published_at }
    },
    async versions() {
      const rows = must('rota_versions', await db.from('rota_versions').select('id, published_at, issued_to:data->>issuedTo')
        .not('published_at', 'is', null).order('published_at', { ascending: false }).limit(100))
      return (rows ?? []).map(r => ({ id: r.id as string, publishedAt: r.published_at as string, issuedTo: r.issued_to as string }))
    },
    async saveDraft(rota, now) {
      // Previews nobody published, a day old.
      must('rota_versions', await db.from('rota_versions').delete().is('published_at', null).lt('created_at', new Date(now.getTime() - 86_400_000).toISOString()))
      const row = must('rota_versions', await db.from('rota_versions').insert({ data: rota }).select('id').single())
      return (row as { id: string }).id
    },
    async goLive(id, base, now) {
      if (!UUID.test(id) || (base && !UUID.test(base))) return false
      // One statement in the database, so two people publishing at once
      // cannot both win (migration 111).
      return must('rota_go_live', await db.rpc('rota_go_live', { version: id, base, at: now.toISOString() })) === true
    },
    async nameByToken(token) {
      return must('rota_links', await db.from('rota_links').select('name').eq('token', token).maybeSingle())?.name ?? null
    },
    async links() {
      const rows = must('rota_links', await db.from('rota_links').select('name, token'))
      return new Map((rows ?? []).map(r => [r.name as string, r.token as string]))
    },
    async addLinks(links) {
      must('rota_links', await db.from('rota_links').upsert(links, { onConflict: 'name', ignoreDuplicates: true }))
    },
    async setLink(name, token) {
      must('rota_links', await db.from('rota_links').upsert({ name, token }, { onConflict: 'name' }))
    },
    async deleteAll() {
      // Links first: a run that stops halfway has already shut every page.
      must('rota_links', await db.from('rota_links').delete().not('name', 'is', null))
      must('rota_state', await db.from('rota_state').delete().eq('id', 1))
      must('rota_versions', await db.from('rota_versions').delete().not('id', 'is', null))
    },
  }
}

export function rotaDeps(): RotaDeps {
  const db = createAdminClient()
  const preview = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL
  const local = process.env.NODE_ENV !== 'production' && !process.env.VERCEL
  return {
    store: rotaStore(db),
    env: { ROTA_ADMINS: process.env.ROTA_ADMINS, ROTA_NAMES: process.env.ROTA_NAMES, ROTA_SECRET: process.env.ROTA_SECRET },
    origin: local ? 'http://localhost:3000' : preview ? `https://${preview}` : 'https://greendot.live',
    secure: !local,
    now: new Date(),
    async signIn(identifier, password, address) {
      // Green Dot's own password check, its limit on wrong tries included.
      const out = await runAccount({ token: null, action: 'sign-in', identifier, password, address }, accountStore(db), new Date())
      const body = out.body as { session?: { access_token?: string }; error?: string }
      const token = body.session?.access_token
      if (out.status !== 200 || !token) return { status: out.status === 200 ? 503 : out.status, error: body.error ?? 'Could not sign in. Try again.' }
      const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }).auth
      const { data } = await auth.getUser(token)
      // The rota keeps its own cookie, so this one Green Dot session is closed again.
      await db.auth.admin.signOut(token, 'local').catch(() => null)
      return data.user ? { userId: data.user.id } : { status: 503, error: 'Could not sign in. Try again.' }
    },
    async emailOf(userId) {
      const { data, error } = await db.auth.admin.getUserById(userId)
      const u = data?.user
      if (error || !u || u.is_anonymous || !u.email_confirmed_at) return null
      return u.email ?? null
    },
  }
}
