import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Archives — Toutes les Actualités du Gabon',
  description: 'Archives des actualités du Gabon, réservées à l\'offre Professionnel : recherche par date, source et catégorie. Politique, économie, société, sport et culture gabonaise.',
  alternates: { canonical: '/archives-generales' },
  openGraph: {
    title: 'Archives — Toutes les Actualités du Gabon',
    description: 'Archives complètes des actualités gabonaises par date, source et catégorie.',
    url: '/archives-generales',
  },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
