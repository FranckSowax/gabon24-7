import type { Metadata } from 'next'
import { ContactLink, Info, LegalLink, LegalPage, Section } from '@/components/legal/LegalPage'
import { isCompanyComplete } from '@/lib/company'
import { REFERRALS_OPEN } from '@/lib/financement'

export const metadata: Metadata = {
  title: "Conditions d'utilisation | Gabon Insight",
  description: "Règles d'utilisation du site et des services Gabon Insight.",
  robots: { index: isCompanyComplete, follow: true },
}

export default function ConditionsUtilisation() {
  return (
    <LegalPage title="Conditions générales d’utilisation">
      <Section title="1. Objet">
        <p>
          Ces conditions fixent les règles d&apos;utilisation de gaboninsight.com, édité par{' '}
          <Info field="name" label="nom de la société" /> (voir les{' '}
          <LegalLink href="/mentions-legales">mentions légales</LegalLink>). En créant un compte, vous les acceptez.
          Les achats relèvent aussi des <LegalLink href="/conditions-de-vente">conditions de vente</LegalLink>.
        </p>
      </Section>
      <Section title="2. Services proposés">
        <ul>
          <li>Lecture et recherche d&apos;actualités gabonaises issues de sources publiques et de médias.</li>
          <li>Outils pour les projets : analyses, plans, formations et documents créés avec l&apos;aide de l&apos;intelligence artificielle.</li>
          <li>Veille et alertes, sondages, quiz et espaces publicitaires.</li>
        </ul>
        <p>Une partie des services est gratuite ; les autres demandent des crédits ou un abonnement.</p>
      </Section>
      <Section title="3. Votre compte">
        <ul>
          <li>Donnez des informations exactes et gardez votre mot de passe secret.</li>
          <li>Prévenez-nous vite si quelqu&apos;un utilise votre compte sans votre accord.</li>
          <li>
            Vous pouvez supprimer votre compte depuis votre profil. Cette suppression est définitive : vos projets,
            vos crédits restants et votre abonnement en cours sont perdus.
          </li>
        </ul>
      </Section>
      <Section title="4. Usages interdits">
        <ul>
          <li>Publier ou envoyer un contenu illégal, haineux, diffamatoire ou trompeur.</li>
          <li>Utiliser l&apos;identité, le numéro ou les données d&apos;une autre personne sans son accord.</li>
          <li>Copier massivement le site, contourner les limites ou les paiements, ou perturber le service.</li>
          <li>Fausser un sondage, un quiz ou une campagne publicitaire.</li>
        </ul>
      </Section>
      <Section title="5. Actualités et sources">
        <p>
          Les articles viennent de médias et d&apos;institutions tiers, responsables de leurs contenus. Nous pouvons
          retirer un contenu signalé. Les contenus publicitaires sont présentés comme tels.
        </p>
      </Section>
      <Section title="6. Contenus créés par intelligence artificielle">
        <p>
          Les résumés, analyses, plans d&apos;affaires, formations et réponses créés par intelligence artificielle
          peuvent contenir des erreurs. Vérifiez-les avant de les utiliser. Ils ne remplacent pas l&apos;avis
          d&apos;un avocat, d&apos;un comptable, d&apos;une banque ou d&apos;un autre professionnel.
        </p>
        <p>
          Les simulations de financement sont indicatives : elles ne sont ni une offre de crédit, ni un accord de
          financement.
        </p>
        <p>
          {REFERRALS_OPEN
            ? 'Avec Gabon Insight Project, vous pouvez nous autoriser à présenter votre dossier à des financeurs, et retirer cet accord à tout moment.'
            : 'Gabon Insight Project vous aide à préparer un dossier de financement. Vous le remettez vous-même au financeur de votre choix : Gabon Insight ne le transmet pas et ne met pas en relation.'}{' '}
          Gabon Insight ne prête pas d&apos;argent et ne garantit ni réponse, ni accord, ni taux : chaque financeur décide
          seul. Vous répondez de l&apos;exactitude des informations du dossier.
        </p>
      </Section>
      <Section title="7. Vos contenus">
        <p>
          Vos projets et documents restent à vous. Vous nous autorisez à les stocker et à les traiter, y compris par
          nos prestataires d&apos;intelligence artificielle, uniquement pour vous fournir le service. Si vous créez un
          lien de partage, toute personne qui a ce lien peut consulter ce que vous partagez.
        </p>
      </Section>
      <Section title="8. Notifications et e-mails de veille">
        <p>
          Les notifications arrivent sur les appareils où vous les activez, et le récapitulatif aux adresses que vous
          indiquez. N&apos;ajoutez l&apos;adresse d&apos;une autre personne qu&apos;avec son accord. Vous pouvez tout arrêter depuis
          votre veille, les réglages de votre appareil ou le lien présent dans chaque e-mail. La réception dépend aussi
          de votre appareil, de votre connexion et de votre messagerie.
        </p>
      </Section>
      <Section title="9. Disponibilité et responsabilité">
        <p>
          Nous faisons de notre mieux pour garder le service disponible, sans pouvoir garantir l&apos;absence
          d&apos;interruption ou d&apos;erreur. Rien dans ces conditions ne limite les droits que la loi vous
          accorde.
        </p>
      </Section>
      <Section title="10. Suspension">
        <p>
          Nous pouvons suspendre un compte qui enfreint ces conditions. Sauf urgence ou fraude, nous vous prévenons
          et vous laissons répondre. Pour contester, écrivez à <ContactLink />.
        </p>
      </Section>
      <Section title="11. Modification et droit applicable">
        <p>
          Nous pouvons modifier ces conditions ; la date en haut de page indique la dernière version. Elles sont
          soumises au droit gabonais. En cas de désaccord, contactez-nous d&apos;abord pour chercher une solution
          amiable ; à défaut, les tribunaux gabonais compétents peuvent être saisis.
        </p>
      </Section>
    </LegalPage>
  )
}
