/**
 * Informations légales de l'éditeur, affichées sur les pages CGU, CGV et mentions légales.
 * Laisser `null` tant que l'information n'est pas confirmée : la page affiche alors « à compléter »
 * et n'est pas proposée aux moteurs de recherche.
 */
export const COMPANY: Record<
  'name' | 'legalForm' | 'address' | 'registration' | 'taxId' | 'phone' | 'publicationDirector' | 'taxNotice',
  string | null
> = {
  name: null, // Dénomination sociale
  legalForm: null, // SARL, SA, entreprise individuelle… et capital s'il y en a un
  address: null, // Adresse du siège
  registration: null, // Numéro RCCM
  taxId: null, // NIF
  phone: null,
  publicationDirector: null, // Directeur ou directrice de la publication
  taxNotice: null, // « toutes taxes comprises » ou « TVA non applicable »
}

export const CONTACT_EMAIL = 'contact@gaboninsight.com'

export const LEGAL_LAST_UPDATE = '25 décembre 2026'

export const isCompanyComplete = Object.values(COMPANY).every(Boolean)

export const LEGAL_LINKS = [
  { href: '/mentions-legales', label: 'Mentions légales' },
  { href: '/conditions-utilisation', label: 'CGU' },
  { href: '/conditions-de-vente', label: 'CGV' },
  { href: '/politique-de-confidentialite', label: 'Confidentialité' },
  { href: '/suppression-des-donnees', label: 'Suppression des données' },
]
