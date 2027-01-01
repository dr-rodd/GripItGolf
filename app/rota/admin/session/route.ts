import type { NextRequest } from 'next/server'
import { addressOf } from '@/app/api/entry/store'
import { guarded, signIn } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// POST /rota/admin/session — a Green Dot sign-in, held against ROTA_ADMINS.
export const dynamic = 'force-dynamic'

export function POST(req: NextRequest) { return guarded(() => signIn(req, rotaDeps(), addressOf(req))) }
