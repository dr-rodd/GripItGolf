import { adminCards, guarded } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// GET /rota/admin/cards — a QR card a registrar, to print.
export const dynamic = 'force-dynamic'

export function GET(req: Request) { return guarded(() => adminCards(req, rotaDeps())) }
