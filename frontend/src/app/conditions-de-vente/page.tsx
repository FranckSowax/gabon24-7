import type { Metadata } from 'next'
import { ContactLink, Info, LegalLink, LegalPage, Section } from '@/components/legal/LegalPage'
import { isCompanyComplete } from '@/lib/company'

export const metadata: Metadata = {
  title: 'Conditions de vente | Gabon Insight',
  description: 'Prix, paiement, livraison et annulation des achats sur Gabon Insight.',
  robots: { index: isCompanyComplete, follow: true },
}

export default function ConditionsDeVente() {
  return (
    <LegalPage title="Conditions générales de vente">
      <Section title="1. Vendeur">
        <p>
          <Info field="name" label="nom de la société" />, <Info field="address" label="adresse complète" />, RCCM{' '}
          <Info field="registration" label="numéro RCCM" />, NIF <Info field="taxId" label="numéro NIF" />. Contact :{' '}
          <ContactLink />, <Info field="phone" label="téléphone" />.
        </p>
      </Section>
      <Section title="2. Ce que nous vendons">
        <ul>
          <li><strong>Packs de crédits</strong> : à utiliser dans les outils du site.</li>
          <li><strong>Abonnements Premium et Professionnel</strong> : accès à des services et crédits ajoutés chaque mois.</li>
          <li><strong>Veille et alertes</strong> : surveillance de vos mots-clés et envoi par WhatsApp.</li>
          <li><strong>Campagnes publicitaires</strong> : diffusion d&apos;une annonce après validation.</li>
          <li><strong>Quiz payants</strong> : participation selon le règlement affiché avant l&apos;inscription.</li>
        </ul>
      </Section>
      <Section title="3. Prix">
        <p>
          Les prix sont en francs CFA (XAF), <Info field="taxNotice" label="taxes comprises ou non" />. Le prix
          applicable est celui affiché au moment du paiement. Votre opérateur peut ajouter ses propres frais.
        </p>
      </Section>
      <Section title="4. Commande et paiement">
        <ul>
          <li>Vous choisissez une offre, vérifiez le récapitulatif, acceptez ces conditions, puis payez sur le portail E-Billing.</li>
          <li>Tant que vous n&apos;avez pas validé sur ce portail, vous pouvez revenir en arrière pour corriger votre choix.</li>
          <li>Nous ne recevons ni votre code Mobile Money, ni vos données de carte.</li>
          <li>Le paiement en ligne est limité à 500 000 FCFA. Au-delà, contactez-nous.</li>
          <li>La commande se fait en français. Vos paiements restent consultables dans votre espace.</li>
        </ul>
      </Section>
      <Section title="5. Livraison">
        <p>
          Les crédits et les accès sont ajoutés à votre compte dès que le paiement est confirmé, en général en
          quelques minutes. Une campagne publicitaire démarre après sa validation.
        </p>
        <p>
          Si rien n&apos;est arrivé, écrivez à <ContactLink /> avec la référence du paiement. Un achat payé que nous
          ne pouvons pas livrer est remboursé dans les 30 jours au plus tard.
        </p>
      </Section>
      <Section title="6. Droit de rétractation et remboursement">
        <p>
          La loi gabonaise n° 025/2021 sur les transactions électroniques donne au consommateur 14 jours calendaires
          pour se rétracter d&apos;un achat à distance, avec des exceptions.
        </p>
        <ul>
          <li>
            <strong>Crédits et abonnements Premium ou Professionnel</strong> : ce sont des contenus numériques livrés
            tout de suite. Avant de payer, vous demandez cette livraison immédiate et reconnaissez perdre votre droit
            de rétractation. Une fois livrés, ils ne sont pas remboursés.
          </li>
          <li>
            <strong>Veille et alertes</strong> : vous pouvez vous rétracter dans les 14 jours suivant l&apos;achat,
            tant que le service n&apos;a pas été entièrement fourni.
          </li>
          <li><strong>Quiz</strong> : la participation à une session prévue à une date précise n&apos;est pas remboursée.</li>
          <li><strong>Campagnes publicitaires</strong> : achetées pour une activité professionnelle, elles n&apos;ouvrent pas ce droit.</li>
        </ul>
        <p>
          Pour vous rétracter, écrivez à <ContactLink /> avec la référence du paiement, sans avoir à vous justifier.
          Lorsque ce droit s&apos;applique, nous remboursons sous 14 jours par le même moyen de paiement. Nous ne
          proposons pas d&apos;autre garantie de remboursement.
        </p>
      </Section>
      <Section title="7. Durée et fin des abonnements">
        <ul>
          <li>Un abonnement dure le temps payé : un ou douze mois.</li>
          <li>Il n&apos;y a aucun prélèvement automatique. Sans nouveau paiement, l&apos;abonnement s&apos;arrête à son terme.</li>
          <li>Un arrêt demandé avant le terme ne donne pas lieu à un remboursement, hors cas prévus à l&apos;article 6 ou par la loi.</li>
        </ul>
      </Section>
      <Section title="8. Crédits">
        <p>
          Les crédits d&apos;un pack sont valables au moins pendant la durée indiquée sur ce pack. Ceux d&apos;un
          abonnement sont reportés d&apos;un mois à l&apos;autre tant qu&apos;il est actif. Les crédits sont personnels, ne
          peuvent pas être revendus ni échangés contre de l&apos;argent, et sont perdus si vous supprimez votre compte.
        </p>
      </Section>
      <Section title="9. Publicité">
        <p>
          L&apos;annonceur garantit qu&apos;il a le droit d&apos;utiliser ses textes et images et que son annonce
          respecte la loi. Nous pouvons refuser une annonce ; si elle a été payée et n&apos;a pas été diffusée, nous
          la remboursons.
        </p>
      </Section>
      <Section title="10. Réclamations et litiges">
        <p>
          Écrivez à <ContactLink /> avec la référence du paiement. Ces conditions sont soumises au droit gabonais. Si
          aucune solution amiable n&apos;est trouvée, les tribunaux gabonais compétents peuvent être saisis.
        </p>
      </Section>
      <Section title="11. Données personnelles">
        <p>
          Elles sont traitées selon notre{' '}
          <LegalLink href="/politique-de-confidentialite">politique de confidentialité</LegalLink>. Les paiements sont
          conservés pour la comptabilité ; si vous supprimez votre compte, ils ne sont plus reliés à votre identité.
        </p>
      </Section>
    </LegalPage>
  )
}
