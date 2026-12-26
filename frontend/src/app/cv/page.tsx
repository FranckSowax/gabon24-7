import type { Metadata } from 'next'
import CvPage from './CvPage'

const title = 'Créer un CV moderne au Gabon — Word et PDF'
const description = "Répondez à quelques questions, l'IA met en forme votre CV. Modifiez tout, puis téléchargez-le en Word ou en PDF."

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/cv' },
  openGraph: { title, description, url: '/cv' },
}

export default function Page() {
  return <CvPage />
}
