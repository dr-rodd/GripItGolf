import sharp from 'sharp'
import { notFound } from '@/lib/rota/server'

// The rota's home-screen icon: a heartbeat on teal, drawn from shapes so it
// needs no font.
export const dynamic = 'force-dynamic'

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#24514F"/><path d="M96 270h78l34-92 62 176 46-120 20 36h80" fill="none" stroke="#F2C14E" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/></svg>`

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = { '180': 180, '192': 192, '512': 512 }[(await params).size]
  if (!size) return notFound()
  const png = await sharp(Buffer.from(SVG)).resize(size, size).png().toBuffer()
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400',
      'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer',
    },
  })
}
