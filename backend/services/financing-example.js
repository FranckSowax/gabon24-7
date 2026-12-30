/** Projet inventé, pour montrer un format de dossier sans utiliser celui d'un porteur. */
const { DOCUMENTS } = require('./financing-format');

const EXAMPLE = {
  project: {
    proposition_titre: 'Atelier de transformation de manioc (exemple)',
    secteur_selectionne: 'Agroalimentaire',
    location: 'Ntoum, Estuaire',
    proposition_description: 'Un atelier qui achète le manioc aux producteurs voisins et le transforme en bâtons et en farine, vendus emballés aux épiceries et aux cantines.',
    problem_solving: 'Une partie des récoltes se perd faute de transformation près des champs.',
    target_audience: 'Épiceries de quartier, cantines et restaurants de Libreville et d\'Akanda.',
    market_size: 'Chiffre à documenter par le porteur.',
    competitors: 'Vendeuses de marché et produits importés.',
    unique_value: 'Produit local emballé, avec une date et une origine.',
    revenue_model: 'Vente en gros aux épiceries, contrats mensuels avec les cantines.',
    pricing_strategy: 'Prix de gros par carton, revu chaque trimestre.',
    cost_structure: 'Matière première, salaires, énergie, emballage et transport.',
    proposition_revenus_mensuels: '2 400 000 FCFA (chiffre inventé)',
    proposition_rentabilite: 'À partir du huitième mois (chiffre inventé)',
    team_size: '2-5',
    timeline: '3-6-mois',
    proposition_actions_immediates: ['Signer le bail de l\'atelier', 'Commander la râpe et la presse', 'Former l\'équipe à l\'hygiène'],
    short_term_goals: 'Livrer dix points de vente réguliers en six mois.',
    risks: 'Panne de courant : groupe de secours prévu. Hausse du manioc : contrats avec cinq producteurs.',
  },
  simulation: { montant_demande: 10000000, apport_personnel: 3000000, apport_pct: 30, duree_mois: 36, taux_annuel: 12, mensualite: 232500 },
  answers: {
    nom_porteur: 'Nom fictif', telephone: 'Numéro fictif', email: 'exemple@exemple.ga',
    raison_sociale: 'Entreprise fictive', numero_rccm: 'Numéro fictif', garanties: 'Nantissement du matériel acheté.',
    utilisation_fonds: 'Râpe et presse, aménagement du local, trois mois de matière première.',
  },
  docs: Object.keys(DOCUMENTS).slice(0, 5).map((doc_type) => ({ doc_type, file_name: 'exemple.pdf', file_url: '' })),
};

module.exports = { EXAMPLE };
