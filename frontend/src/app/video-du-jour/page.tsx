import { Metadata } from 'next'
import Header from '@/components/layout/Header'
import DailyVideoPlayer from '@/components/news/DailyVideoPlayer'

const title = 'La vidéo du jour — L\'actualité du Gabon en bref'
const description = 'Le résumé vidéo de l\'actualité du Gabon, chaque jour sur Gabon Insight.'

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/video-du-jour' },
  openGraph: { title, description, url: '/video-du-jour' },
}

/** Page ouverte par la notification quotidienne de la vidéo du jour. */
export default function VideoDuJourPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <Header />
      <main className="mx-auto max-w-xl px-4 py-4">
        <DailyVideoPlayer />
      </main>
    </div>
  )
}
