import type { Metadata } from 'next'
import TripHeader from '@/app/components/TripHeader'
import { EmptyState, PageTitle } from '@/app/components/ui'

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } }

/**
 * Any address that leads nowhere — a mistyped link, an old one, a club or
 * event that is not there — in the site's own clothes rather than Next's
 * bare white (or black) 404. The mark is the way home, as on Join.
 */
export default function NotFound() {
  return (
    <main className="min-h-dvh paper">
      <TripHeader backTo="/" />
      <div className="max-w-md mx-auto px-4 pt-4 pb-16 flex flex-col gap-4 page-enter">
        <PageTitle>Page not found</PageTitle>
        <EmptyState
          message="Nothing is at this address. Check the link, or start again from the front page."
          actionLabel="Go to the front page"
          actionHref="/"
        />
      </div>
    </main>
  )
}
