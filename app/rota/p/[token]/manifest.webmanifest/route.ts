import { guarded, manifest } from '@/lib/rota/server'
import { rotaDeps } from '@/lib/rota/store'

// The page's own app manifest, so a home-screen icon opens this page and not Green Dot.
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return guarded(() => manifest(rotaDeps(), token))
}
