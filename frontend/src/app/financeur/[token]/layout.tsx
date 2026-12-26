import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Dossier de financement | Gabon Insight',
  robots: { index: false, follow: false },
  // Le lien vaut accès : il ne doit pas partir vers d'autres sites.
  referrer: 'no-referrer',
}

export default function FinanceurLayout({ children }: { children: React.ReactNode }) {
  return children
}
