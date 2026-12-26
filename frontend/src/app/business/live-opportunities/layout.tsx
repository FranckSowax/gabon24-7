import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Gabon Insight Project — De l\'idée au dossier de financement',
  description: 'Transforme une actualité gabonaise en projet ficelé et en dossier de financement. Gabon Insight le relit puis le présente à des banques, microfinances et investisseurs.',
  alternates: { canonical: '/business/live-opportunities' },
  openGraph: {
    title: 'Gabon Insight Project — Financement entrepreneurial au Gabon',
    description: 'Analyse, plan d\'action, simulation de crédit et dossier complet, présenté aux financeurs du portefeuille Gabon Insight.',
    url: '/business/live-opportunities',
  },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
