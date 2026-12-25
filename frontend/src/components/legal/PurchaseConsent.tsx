'use client'

import Link from 'next/link'

interface PurchaseConsentProps {
  checked: boolean
  onChange: (checked: boolean) => void
  /** Contenu numérique livré tout de suite : le client renonce au délai légal de rétractation. */
  immediateDelivery?: boolean
  dark?: boolean
}

/** Accord du client avant paiement. Le texte doit rester aligné sur l'article 6 des CGV. */
export default function PurchaseConsent({ checked, onChange, immediateDelivery, dark }: PurchaseConsentProps) {
  return (
    <label className={`flex items-start gap-3 text-sm cursor-pointer ${dark ? 'text-gray-300' : 'text-gray-700'}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-5 h-5 flex-shrink-0 accent-orange-500"
      />
      <span>
        J&apos;accepte les{' '}
        <Link
          href="/conditions-de-vente"
          target="_blank"
          className={`underline ${dark ? 'text-orange-400' : 'text-orange-600'}`}
        >
          conditions de vente
        </Link>
        {immediateDelivery
          ? '. Je demande la livraison immédiate et je reconnais perdre mon droit de rétractation dès que l’achat est livré.'
          : '.'}
      </span>
    </label>
  )
}
