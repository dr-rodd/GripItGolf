import { act, guarded } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// POST /rota/admin/act — publish, go back, reset a link, delete everything, sign out.
export const dynamic = 'force-dynamic'

export function POST(req: Request) { return guarded(() => act(req, rotaDeps())) }
