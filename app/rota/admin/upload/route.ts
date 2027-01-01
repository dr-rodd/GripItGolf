import { upload, guarded } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// POST /rota/admin/upload — a workbook, checked and kept as a draft.
export const dynamic = 'force-dynamic'

export function POST(req: Request) { return guarded(() => upload(req, rotaDeps())) }
