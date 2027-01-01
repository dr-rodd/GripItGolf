import { adminGet, guarded } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// GET /rota/admin — sign in, or the rota's admin page and a draft's preview.
export const dynamic = 'force-dynamic'

export function GET(req: Request) { return guarded(() => adminGet(req, rotaDeps())) }
