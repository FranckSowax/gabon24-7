/**
 * Mention « Publicité » des contenus payés. Un seul composant pour que la
 * mention soit la même sur la page de l'article et dans toutes les listes.
 *
 * @example
 *   {article.is_sponsored && <SponsoredLabel />}
 */
export default function SponsoredLabel({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block flex-shrink-0 rounded bg-amber-300 px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none tracking-wide text-gray-900 ${className}`}
    >
      Publicité
    </span>
  )
}
