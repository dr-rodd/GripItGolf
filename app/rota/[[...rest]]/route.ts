import { notFound } from '@/lib/rota/server'

// Anything else under /rota: the rota's own not-found, with its headers.
export function GET() { return notFound() }
