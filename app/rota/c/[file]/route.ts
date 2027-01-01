import { feed, guarded } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// GET /rota/c/<link>.ics — one registrar's calendar. Google's and Apple's
// servers fetch it without signing in; the link is the protection.
export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  return guarded(() => feed(req, rotaDeps(), file))
}
