/**
 * Format de dossier propre à chaque financeur.
 *
 * Un format est une suite de rubriques (paramètres à faire apparaître) et une liste de
 * pièces. Paramètres et pièces viennent du catalogue ci-dessous, ou sont propres au
 * financeur (clé `x_…`) : le porteur y répond alors lui-même.
 */
const { z } = require('zod');

const fcfa = (n) => (n === null || n === undefined || n === '' || Number.isNaN(Number(n))
  ? null : `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(n))).replace(/\s/g, ' ')} FCFA`);
/** Ce que le financeur prêterait : le coût du projet moins l'apport. */
const creditOf = (sim, submission) => (sim?.montant_demande
  ? Number(sim.montant_demande) - Number(sim.apport_personnel || 0)
  : Number(submission?.montant_demande) || null);

const CODES = {
  solo: '1 personne', '2-5': '2 à 5 personnes', '6-10': '6 à 10 personnes', '11+': '11 personnes ou plus',
  '1-3-mois': '1 à 3 mois', '3-6-mois': '3 à 6 mois', '6-12-mois': '6 à 12 mois', '12+-mois': 'Plus de 12 mois',
};
// Valeurs d'attente écrites par le formulaire : ce ne sont pas des réponses.
const PLACEHOLDER = /^(à (calculer|estimer|définir|préciser)|non (précisé|défini)e?|—|-)$/i;
const clean = (v) => {
  if (v === null || v === undefined) return null;
  const s = (Array.isArray(v)
    ? v.map((x) => (typeof x === 'string' ? x : x?.titre || x?.action || x?.label || x?.name || '')).filter(Boolean).join('\n')
    : CODES[v] || String(v)).trim();
  return !s || PLACEHOLDER.test(s) ? null : s;
};
const pick = (...keys) => ({ project }) => keys.map((k) => clean(project?.[k])).find(Boolean) || null;

// computed : chiffre issu de la simulation, le porteur ne le retape pas.
// personal : montré au financeur seulement si le porteur accepte de partager son identité.
const FIELDS = {
  nom_porteur: { label: 'Nom et prénom du porteur', personal: true },
  telephone: { label: 'Téléphone du porteur', personal: true },
  email: { label: 'E-mail du porteur', personal: true },
  adresse: { label: 'Adresse du porteur', personal: true },
  experience: { label: 'Expérience et formation du porteur', long: true },
  raison_sociale: { label: 'Nom de l\'entreprise' },
  forme_juridique: { label: 'Forme juridique' },
  numero_rccm: { label: 'Numéro RCCM' },
  numero_nif: { label: 'Numéro NIF' },
  date_creation: { label: 'Date de création de l\'entreprise' },
  titre: { label: 'Intitulé du projet', get: pick('proposition_titre', 'title', 'article_title') },
  secteur: { label: 'Secteur d\'activité', get: pick('secteur_selectionne', 'secteur_principal') },
  localisation: { label: 'Lieu d\'implantation', get: pick('location') },
  description: { label: 'Description du projet', long: true, get: pick('proposition_description', 'description', 'project_idea') },
  besoin: { label: 'Besoin auquel le projet répond', long: true, get: pick('problem_solving', 'problematique_centrale') },
  clientele: { label: 'Clientèle visée', long: true, get: pick('target_audience', 'acteurs_impactes') },
  marche: { label: 'Taille du marché', long: true, get: pick('market_size') },
  concurrence: { label: 'Concurrents', long: true, get: pick('competitors') },
  avantages: { label: 'Avantages du projet', long: true, get: pick('unique_value', 'proposition_avantages_concurrentiels') },
  modele_revenus: { label: 'Modèle de revenus', long: true, get: pick('revenue_model') },
  prix: { label: 'Prix de vente', long: true, get: pick('pricing_strategy') },
  charges: { label: 'Charges d\'exploitation', long: true, get: pick('cost_structure') },
  revenus_mensuels: { label: 'Revenus mensuels prévus', get: pick('proposition_revenus_mensuels') },
  rentabilite: { label: 'Rentabilité prévue', get: pick('proposition_rentabilite') },
  chiffre_affaires: { label: 'Chiffre d\'affaires du dernier exercice' },
  utilisation_fonds: { label: 'Utilisation des fonds', long: true },
  garanties: { label: 'Garanties proposées', long: true },
  engagements: { label: 'Crédits en cours', long: true },
  equipe: { label: 'Équipe', get: pick('team_size') },
  emplois: { label: 'Emplois créés' },
  calendrier: { label: 'Calendrier de lancement', get: pick('timeline') },
  actions: { label: 'Prochaines étapes', long: true, get: pick('proposition_actions_immediates') },
  objectifs: { label: 'Objectifs', long: true, get: pick('short_term_goals', 'long_term_goals') },
  risques: { label: 'Risques et réponses prévues', long: true, get: pick('risks') },
  impact: { label: 'Impact social et environnemental', long: true },
  cout_projet: { label: 'Coût du projet', computed: true, get: ({ simulation: s }) => fcfa(s?.montant_demande) },
  apport: { label: 'Apport personnel', computed: true, get: ({ simulation: s }) => (s ? `${fcfa(s.apport_personnel || 0)} (${Math.round(s.apport_pct || 0)} %)` : null) },
  credit: { label: 'Financement demandé', computed: true, get: ({ simulation: s }) => fcfa(creditOf(s)) },
  duree: { label: 'Durée souhaitée', computed: true, get: ({ simulation: s }) => (s?.duree_mois ? `${s.duree_mois} mois` : null) },
  mensualite: { label: 'Mensualité simulée', computed: true, get: ({ simulation: s }) => (s?.mensualite ? `${fcfa(s.mensualite)}, au taux de ${String(s.taux_annuel).replace('.', ',')} % supposé par le porteur` : null) },
};

const DOCUMENTS = {
  business_plan: { label: 'Business plan' },
  plan_action: { label: 'Plan d\'action' },
  illustration: { label: 'Infographie' },
  devis: { label: 'Devis ou factures proforma' },
  rccm: { label: 'RCCM' },
  statuts: { label: 'Statuts de l\'entreprise' },
  nif: { label: 'Attestation NIF' },
  etats_financiers: { label: 'États financiers' },
  previsionnel: { label: 'Prévisions financières' },
  quitus_fiscal: { label: 'Quitus fiscal' },
  attestation_cnss: { label: 'Attestation CNSS' },
  bail: { label: 'Bail ou titre foncier' },
  cv: { label: 'CV du porteur', personal: true },
  cni: { label: 'Pièce d\'identité', personal: true },
  photo_identite: { label: 'Photos d\'identité', personal: true },
  rib: { label: 'RIB', personal: true },
  releve_bancaire: { label: 'Relevés bancaires', personal: true },
  justificatif_domicile: { label: 'Justificatif de domicile', personal: true },
  attestation_revenus: { label: 'Justificatif de revenus', personal: true },
  casier_judiciaire: { label: 'Casier judiciaire', personal: true },
};
// Une pièce peut en remplacer une autre.
const SAME_AS = { cni: ['passeport'], rccm: ['kbis'] };

// Format appliqué tant que le financeur n'a pas précisé le sien.
const DEFAULT_FORMAT = {
  sections: [
    { title: 'Le projet', fields: ['titre', 'secteur', 'localisation', 'description', 'besoin'] },
    { title: 'Le marché', fields: ['clientele', 'marche', 'concurrence', 'avantages'] },
    { title: 'Les chiffres', fields: ['modele_revenus', 'prix', 'charges', 'revenus_mensuels', 'rentabilite'] },
    { title: 'Le financement', fields: ['cout_projet', 'apport', 'credit', 'duree', 'mensualite'] },
    { title: 'La mise en œuvre', fields: ['equipe', 'calendrier', 'actions', 'objectifs', 'risques'] },
  ].map((s) => ({ ...s, fields: s.fields.map((key) => ({ key, required: ['titre', 'description', 'credit'].includes(key) })) })),
  documents: ['business_plan', 'plan_action', 'illustration', 'devis', 'rccm'].map((key) => ({ key, required: key === 'business_plan' })),
};

const itemSchema = (catalog) => z.object({
  key: z.string().regex(/^[a-z0-9_]{2,40}$/, 'Clé invalide'),
  label: z.string().trim().max(200).optional().nullable(),
  help: z.string().trim().max(500).optional().nullable(),
  required: z.boolean().optional(),
  personal: z.boolean().optional(),
}).refine((i) => Object.hasOwn(catalog, i.key) || (i.key.startsWith('x_') && i.label), { message: 'Paramètre inconnu, ou sans intitulé' });
const unique = (list) => new Set(list.map((i) => i.key)).size === list.length;

const formatSchema = z.object({
  sections: z.array(z.object({
    title: z.string().trim().min(1, 'Chaque rubrique a besoin d\'un titre').max(120),
    fields: z.array(itemSchema(FIELDS)).max(40),
  })).max(20).optional(),
  documents: z.array(itemSchema(DOCUMENTS)).max(40).optional(),
  min_apport_pct: z.number().min(0).max(100).optional().nullable(),
  max_duree_mois: z.number().int().positive().max(600).optional().nullable(),
  source_url: z.string().trim().max(500).regex(/^https?:\/\//, 'La source doit commencer par https://').optional().nullable().or(z.literal('')),
  verified_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
}).refine((f) => unique((f.sections || []).flatMap((s) => s.fields)) && unique(f.documents || []), { message: 'Un même élément est demandé deux fois' });

const describe = (catalog, item) => {
  const known = Object.hasOwn(catalog, item.key) ? catalog[item.key] : null;
  return {
    key: item.key, label: item.label || known?.label || item.key, help: item.help || null, required: !!item.required,
    // Un élément propre au financeur est tenu pour personnel, sauf indication contraire.
    personal: known ? !!known.personal : item.personal !== false,
    long: known ? !!known.long : true, computed: !!known?.computed,
  };
};

/** Format complet d'un financeur : le sien, ou celui par défaut rubrique par rubrique. */
function resolveFormat(format) {
  const f = format || {};
  return {
    custom: !!(f.sections?.length || f.documents?.length),
    sections: (f.sections?.length ? f.sections : DEFAULT_FORMAT.sections)
      .map((s) => ({ title: s.title, fields: s.fields.map((i) => describe(FIELDS, i)) })),
    documents: (f.documents?.length ? f.documents : DEFAULT_FORMAT.documents).map((i) => describe(DOCUMENTS, i)),
    min_apport_pct: f.min_apport_pct ?? null,
    max_duree_mois: f.max_duree_mois ?? null,
  };
}

const USABLE = (d) => !['rejected', 'needs_resubmit'].includes(d.verification_status);

/** Le dossier d'un projet, rempli selon un format. `docs` : pièces du projet, la plus récente d'abord. */
function fillFormat(format, { project, simulation, answers = {}, docs = [] }) {
  const f = resolveFormat(format);
  const sections = f.sections.map((s) => ({
    title: s.title,
    fields: s.fields.map((i) => {
      const def = Object.hasOwn(FIELDS, i.key) ? FIELDS[i.key] : null;
      const own = def?.get?.({ project, simulation }) || null;
      return { ...i, value: i.computed ? own : clean(answers?.[i.key]) || own };
    }),
  }));
  const documents = f.documents.map((i) => {
    const types = [i.key, ...(SAME_AS[i.key] || [])];
    return { ...i, files: docs.filter((d) => types.includes(d.doc_type) && USABLE(d)) };
  });
  return {
    ...f, sections, documents,
    // Le nom du projet figure en tête du dossier, même si le financeur ne le demande pas.
    title: clean(answers?.titre) || FIELDS.titre.get({ project }) || 'Projet',
    missing_fields: sections.flatMap((s) => s.fields).filter((i) => i.required && !i.value),
    missing_documents: documents.filter((d) => d.required && !d.files.length),
    has_personal: sections.some((s) => s.fields.some((i) => i.personal && i.value)) || documents.some((d) => d.personal && d.files.length),
  };
}

/** @returns {string|null} pourquoi ce financeur ne convient pas au projet, ou null s'il convient */
function mismatch(partner, { project, simulation, submission }) {
  const credit = creditOf(simulation, submission);
  const f = partner.dossier_format || {};
  if (credit && ((partner.min_amount != null && credit < Number(partner.min_amount)) || (partner.max_amount != null && credit > Number(partner.max_amount)))) return 'Montant hors de sa fourchette';
  const secteur = (project?.secteur_selectionne || '').toLowerCase();
  if (partner.sectors?.length && !(secteur && partner.sectors.some((s) => secteur.includes(s.toLowerCase()) || s.toLowerCase().includes(secteur)))) return 'Secteur non couvert';
  if (f.min_apport_pct != null && simulation && Number(simulation.apport_pct || 0) < f.min_apport_pct) return `Apport de ${f.min_apport_pct} % au moins`;
  if (f.max_duree_mois != null && simulation && simulation.duree_mois > f.max_duree_mois) return `Durée de ${f.max_duree_mois} mois au plus`;
  return null;
}

const catalogue = () => {
  const list = (c) => Object.entries(c).map(([key, d]) => ({ key, label: d.label, personal: !!d.personal }));
  return { fields: list(FIELDS), documents: list(DOCUMENTS), default_format: DEFAULT_FORMAT };
};

module.exports = { formatSchema, resolveFormat, fillFormat, mismatch, creditOf, catalogue, FIELDS, DOCUMENTS, DEFAULT_FORMAT };
