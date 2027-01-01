import Link from 'next/link'
import { ArrowRight, Check, Lock } from 'lucide-react'
import { authLink } from '@/lib/return-to'

/** Affiché à la place des archives quand le lecteur n'a pas l'offre Professionnel. */
export default function ArchivesLocked({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 sm:p-10 text-center">
      <div className="w-14 h-14 mx-auto mb-5 rounded-2xl bg-orange-100 flex items-center justify-center">
        <Lock className="w-7 h-7 text-orange-600" />
      </div>
      <h2 className="text-2xl font-bold text-gray-900 mb-3">
        Les archives sont réservées à l&apos;offre Professionnel
      </h2>
      <p className="text-gray-600 max-w-xl mx-auto mb-6">
        Retrouvez les articles de plus de 7 jours et cherchez par date, source ou catégorie.
        L&apos;actualité récente reste en accès libre.
      </p>
      <ul className="inline-block text-left space-y-2 mb-8">
        {['Toutes les archives, avec filtres', '1 000 crédits par mois', 'Veille, Actu+ et Sondages'].map((item) => (
          <li key={item} className="flex items-start gap-3 text-gray-700">
            <Check className="w-5 h-5 text-green-500 flex-shrink-0" />
            <span className="flex-1 min-w-0">{item}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        <Link
          href="/abonnement?plan=pro"
          className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-white bg-gradient-to-r from-orange-500 to-red-600 hover:opacity-90 transition-opacity"
        >
          Voir l&apos;offre Professionnel
          <ArrowRight className="w-4 h-4" />
        </Link>
        {!signedIn && (
          <Link
            href={authLink('signin', '/archives-generales')}
            className="px-6 py-3 rounded-xl font-medium text-gray-700 hover:bg-gray-100 transition-colors"
          >
            Je suis déjà abonné
          </Link>
        )}
      </div>
    </div>
  )
}
