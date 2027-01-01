import { guarded, personal } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// GET /rota/p/<link> — one registrar's page.
export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return guarded(() => personal(req, rotaDeps(), token))
}
