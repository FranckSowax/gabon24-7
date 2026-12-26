import type { Metadata } from 'next'
import { ContactLink, Info, LegalLink, LegalPage, Section } from '@/components/legal/LegalPage'
import { isCompanyComplete } from '@/lib/company'

export const metadata: Metadata = {
  title: 'Mentions légales | Gabon Insight',
  description: 'Éditeur, hébergement et contact du site Gabon Insight.',
  robots: { index: isCompanyComplete, follow: true },
}

export default function MentionsLegales() {
  return (
    <LegalPage title="Mentions légales">
      <Section title="1. Éditeur du site">
        <p>Gabon Insight est une solution développée par la société Studia Academy, éditrice du site gaboninsight.com :</p>
        <ul>
          <li>Dénomination : <Info field="name" label="nom de la société" /></li>
          <li>Forme juridique : <Info field="legalForm" label="forme juridique et capital" /></li>
          <li>Siège : <Info field="address" label="adresse complète" /></li>
          <li>RCCM : <Info field="registration" label="numéro RCCM" /></li>
          <li>NIF : <Info field="taxId" label="numéro NIF" /></li>
          <li>Téléphone : <Info field="phone" label="téléphone" /></li>
          <li>E-mail : <ContactLink /></li>
        </ul>
      </Section>
      <Section title="2. Direction de la publication">
        <p><Info field="publicationDirector" label="nom du directeur ou de la directrice de la publication" /></p>
      </Section>
      <Section title="3. Hébergement">
        <ul>
          <li>Site : Netlify, Inc., 101 2nd Street, San Francisco, CA 94105, États-Unis (netlify.com)</li>
          <li>Serveur applicatif : Railway (railway.com)</li>
          <li>Base de données et comptes : Supabase (supabase.com)</li>
        </ul>
      </Section>
      <Section title="4. Articles de presse et propriété intellectuelle">
        <p>
          Gabon Insight rassemble des actualités publiées par des médias et des institutions. Chaque article reste
          la propriété de son éditeur, dont le nom est indiqué. Les résumés produits par Gabon Insight ne remplacent
          pas l&apos;article d&apos;origine.
        </p>
        <p>
          Le nom, le logo, l&apos;interface et les contenus propres à Gabon Insight ne peuvent pas être réutilisés
          sans autorisation.
        </p>
      </Section>
      <Section title="5. Signaler un contenu ou exercer un droit de réponse">
        <p>
          Si vous êtes cité dans un contenu, ou si vous êtes éditeur et souhaitez une correction ou un retrait,
          écrivez à <ContactLink /> en indiquant l&apos;adresse de la page et le motif de votre demande.
        </p>
      </Section>
      <Section title="6. Données personnelles">
        <p>
          Voir la <LegalLink href="/politique-de-confidentialite">politique de confidentialité</LegalLink> et la page{' '}
          <LegalLink href="/suppression-des-donnees">Suppression des données</LegalLink>.
        </p>
      </Section>
    </LegalPage>
  )
}
