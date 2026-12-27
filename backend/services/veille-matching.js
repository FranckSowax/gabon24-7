/**
 * Quels articles concernent une veille ? Fonctions pures, sans base ni réseau.
 *
 * Une veille retient un article si l'un de ses secteurs, l'un de ses mots-clés,
 * son activité libre OU un terme ajouté par l'agent de veille correspond, et, quand une zone est choisie, si l'article en parle. Étendue :
 *   - `precis` : le titre et les mots-clés de l'article ;
 *   - `large`  : aussi le résumé.
 *
 * WHY: le champ `summary` de certains médias contient tout l'article. Un mot cité en
 * passant y déclenchait des alertes hors sujet (« la formation d'Oyem » pour une
 * équipe de football) : on lit le résumé rédigé par le site, à défaut le début du texte.
 *
 * WHY: comparaison par mots entiers. L'ancienne recherche par morceaux trouvait
 * « can » dans « candidat ». Les accents étant ignorés, éviter ici les termes
 * qui deviennent ambigus (« marché » et « marche », « or », « port » dans Port-Gentil).
 */

// Une activité = des termes, plus parfois une rubrique entière du site.
const SECTORS = {
  agriculture: { group: 'Ressources et énergie', label: 'Agriculture, élevage et pêche', categories: ['Agriculture'], terms: ['agriculture', 'agricole', 'agriculteur', 'élevage', 'pêche', 'cacao', 'palmier à huile', 'huile de palme', 'maraîchage', 'sécurité alimentaire', 'agropastoral', 'aquaculture'] },
  bois: { group: 'Ressources et énergie', label: 'Bois et forêt', terms: ['bois', 'forêt', 'forestier', 'forestière', 'okoumé', 'exploitation forestière', 'sciage', 'nkok', 'gsez'] },
  banque: { group: 'Économie et entreprises', label: 'Banque, finance et assurance', terms: ['banque', 'bancaire', 'microfinance', 'assurance', 'crédit', 'beac', 'cobac', 'bourse des valeurs', 'bvmac', 'financement', 'emprunt', 'obligataire', 'mobile money'] },
  btp: { group: 'Économie et entreprises', label: 'BTP, immobilier et routes', terms: ['btp', 'construction', 'chantier', 'immobilier', 'logement', 'route', 'pont', 'bitumage', 'infrastructure', 'travaux publics', 'génie civil', 'cadastre'] },
  commerce: { group: 'Économie et entreprises', label: 'Commerce et consommation', terms: ['commerce', 'commerçant', 'commercial', 'marché central', 'marché mont-bouët', 'importation', 'exportation', 'douane', 'hausse des prix', 'baisse des prix', 'prix des denrées', 'vie chère', 'supermarché', 'grande distribution', 'consommateur', 'contrefaçon'] },
  marches: { group: 'Économie et entreprises', label: 'Marchés publics et appels d’offres', terms: ['appel d offres', 'marché public', 'marchés publics', 'avis d attribution', 'adjudication', 'manifestation d intérêt', 'dgmp', 'commande publique'] },
  education: { group: 'Société et institutions', label: 'Éducation et formation', categories: ['Éducation'], terms: ['éducation', 'école', 'université', 'lycée', 'enseignant', 'étudiant', 'formation professionnelle', 'baccalauréat', 'bourse d étude'] },
  emploi: { group: 'Économie et entreprises', label: 'Emploi et entrepreneuriat', terms: ['emploi', 'recrutement', 'chômage', 'entrepreneur', 'entrepreneuriat', 'pme', 'startup', 'start-up', 'cnss', 'licenciement'] },
  energie: { group: 'Ressources et énergie', label: 'Énergie, eau et électricité', categories: ['Énergie'], terms: ['énergie', 'électricité', 'seeg', 'délestage', 'barrage', 'hydroélectrique', 'solaire', 'eau potable', 'centrale thermique'] },
  environnement: { group: 'Ressources et énergie', label: 'Environnement et climat', categories: ['Environnement'], terms: ['protection de l environnement', 'environnemental', 'environnementale', 'climat', 'biodiversité', 'parc national', 'pollution', 'crédit carbone', 'conservation', 'anpn'] },
  justice: { group: 'Société et institutions', label: 'Justice, droit et fiscalité', categories: ['Justice'], terms: ['justice', 'tribunal', 'loi', 'ordonnance', 'décret', 'impôt', 'fiscalité', 'fiscal', 'taxe', 'dgi', 'procureur'] },
  mines: { group: 'Ressources et énergie', label: 'Mines', terms: ['mine', 'minier', 'minière', 'manganèse', 'fer de belinga', 'comilog', 'eramet', 'belinga', 'orpaillage', 'mine d or', 'production d or', 'gisement'] },
  petrole: { group: 'Ressources et énergie', label: 'Pétrole et gaz', terms: ['pétrole', 'pétrolier', 'pétrolière', 'hydrocarbure', 'gaz', 'baril', 'sogara', 'assala', 'perenco', 'totalenergies', 'carburant', 'gabon oil company'] },
  politique: { group: 'Société et institutions', label: 'Politique et institutions', categories: ['Politique'], terms: ['conseil des ministres', 'assemblée nationale', 'sénat', 'élection', 'gouvernement'] },
  sante: { group: 'Société et institutions', label: 'Santé', categories: ['Santé'], terms: ['santé', 'hôpital', 'médecin', 'médicament', 'pharmacie', 'cnamgs', 'vaccination', 'épidémie'] },
  sport: { group: 'Société et institutions', label: 'Sport', categories: ['Sport', 'Sports'], terms: ['football', 'panthères', 'championnat', 'fegafoot', 'basket', 'handball'] },
  numerique: { group: 'Économie et entreprises', label: 'Numérique et télécoms', categories: ['Technologie'], terms: ['numérique', 'digital', 'connexion internet', 'haut débit', 'télécoms', 'fibre optique', 'airtel', 'moov', 'arcep', 'aninf', 'cybersécurité', 'intelligence artificielle'] },
  culture: { group: 'Société et institutions', label: 'Tourisme, culture et événements', categories: ['Culture'], terms: ['tourisme', 'touristique', 'hôtel', 'hôtellerie', 'festival', 'culture', 'concert', 'cinéma'] },
  transport: { group: 'Économie et entreprises', label: 'Transport et logistique', categories: ['Transport'], terms: ['transport', 'portuaire', 'port d owendo', 'port autonome', 'port en eau profonde', 'aéroport', 'aérien', 'setrag', 'transgabonais', 'chemin de fer', 'ferroviaire', 'logistique', 'fret', 'taxi', 'oprag', 'maritime'] },
};

const ZONES = {
  estuaire: { label: 'Estuaire (Libreville, Akanda, Owendo)', terms: ['estuaire', 'libreville', 'akanda', 'owendo', 'ntoum', 'kango', 'cocobeach', 'nkok'] },
  'haut-ogooue': { label: 'Haut-Ogooué (Franceville, Moanda)', terms: ['haut-ogooué', 'franceville', 'masuku', 'moanda', 'mounana', 'okondja', 'bongoville', 'lékoni', 'léconi'] },
  'moyen-ogooue': { label: 'Moyen-Ogooué (Lambaréné)', terms: ['moyen-ogooué', 'lambaréné', 'ndjolé'] },
  ngounie: { label: 'Ngounié (Mouila)', terms: ['ngounié', 'mouila', 'ndendé', 'fougamou', 'mbigou', 'lébamba', 'mimongo'] },
  nyanga: { label: 'Nyanga (Tchibanga)', terms: ['nyanga', 'tchibanga', 'mayumba', 'moabi'] },
  'ogooue-ivindo': { label: 'Ogooué-Ivindo (Makokou)', terms: ['ogooué-ivindo', 'makokou', 'booué', 'mékambo', 'ovan', 'belinga'] },
  'ogooue-lolo': { label: 'Ogooué-Lolo (Koulamoutou)', terms: ['ogooué-lolo', 'koulamoutou', 'lastoursville', 'pana'] },
  'ogooue-maritime': { label: 'Ogooué-Maritime (Port-Gentil)', terms: ['ogooué-maritime', 'port-gentil', 'omboué', 'gamba'] },
  'woleu-ntem': { label: 'Woleu-Ntem (Oyem, Bitam)', terms: ['woleu-ntem', 'oyem', 'bitam', 'mitzic', 'minvoul', 'medouneu'] },
};

const SCOPES = ['precis', 'large'];

/** « Les Appels d’offres » → « le appel d offre » : sans accent, ponctuation, pluriel ni lettres décoratives. */
function normalize(text) {
  return String(text || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word))
    .join(' ');
}

const contains = (haystack, term) => Boolean(term) && haystack.includes(` ${term} `);
const padded = (...parts) => ` ${parts.map(normalize).join(' | ')} `;

const INTRO_LENGTH = 300;
const SPORT_CATEGORIES = ['Sport', 'Sports'];

/** Prépare un article une fois pour toutes les veilles. `full` : tout le texte, pour situer l'article. */
function indexArticle(article) {
  const head = padded(article.title, ...(article.keywords || []));
  const intro = article.summary_ai || String(article.summary || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, INTRO_LENGTH);
  return { article, title: padded(article.title), head, wide: `${head}|${padded(intro)}`, full: `${head}|${padded(article.summary, article.summary_ai)}` };
}

const prepared = new Map();
function termsOf(list) {
  const key = list.join('\n');
  if (!prepared.has(key)) {
    if (prepared.size > 5000) prepared.clear();
    prepared.set(key, list.map((term) => [term, normalize(term)]));
  }
  return prepared.get(key);
}

/** « Boulangerie et pâtisserie » → [« Boulangerie », « pâtisserie »]. */
const splitActivity = (text) => String(text || '').split(/[,;/&]|\s(?:et|ou)\s/i).map((part) => part.trim()).filter((part) => part.length > 2);

/**
 * @param {ReturnType<typeof indexArticle>} indexed
 * @param {{keywords?: string[], categories?: string[], other_activity?: string|null, scope?: string,
 *   zone?: string|null, agent_terms?: string[], agent_exclusions?: string[]}} alert
 *   `categories` contient les clés de SECTORS.
 * @returns {{matched: string[], score: number}|null}
 */
function matchArticle(indexed, alert) {
  // Dans un article de sport, beaucoup de mots changent de sens (formation, défense, transfert) :
  // pour qui ne suit pas le sport, le sujet doit être dans le titre ou les mots-clés.
  const offTopicSport = SPORT_CATEGORIES.includes(indexed.article.category) && !(alert.categories || []).includes('sport');
  const text = alert.scope === 'precis' || offTopicSport ? indexed.head : indexed.wide;
  const zone = alert.zone && ZONES[alert.zone];
  // Une ville citée dans le résumé suffit à situer l'article, même en mode précis.
  if (zone && !termsOf(zone.terms).some(([, term]) => contains(indexed.full, term))) return null;

  const matched = [];
  let score = 0;
  const add = (label, term) => {
    matched.push(label);
    score = Math.max(score, term && contains(indexed.title, term) ? 100 : term && contains(indexed.head, term) ? 85 : 65);
  };
  for (const [keyword, term] of termsOf(alert.keywords || [])) if (contains(text, term)) add(keyword, term);
  // Exclusions de l'agent (faux sens d'un mot, comme « formation » au football) : elles
  // valent aussi pour les mots-clés du client, sauf quand l'un d'eux est dans le titre.
  if (score < 100 && termsOf(alert.agent_exclusions || []).some(([, term]) => contains(indexed.head, term))) return null;

  const activity = [...splitActivity(alert.other_activity), ...(alert.agent_terms || [])];
  for (const [label, term] of termsOf(activity)) {
    if (contains(text, term)) { add(alert.other_activity || label, term); break; }
  }
  for (const key of alert.categories || []) {
    const sector = SECTORS[key];
    if (!sector) continue;
    const hit = termsOf(sector.terms).find(([, term]) => contains(text, term));
    if (hit) add(sector.label, hit[1]);
    else if (sector.categories?.includes(indexed.article.category)) add(sector.label, null);
  }
  return matched.length ? { matched, score } : null;
}

/** Même titre repris par plusieurs médias : on garde le premier reçu. Articles triés du plus ancien au plus récent. */
function dedupeByTitle(articles) {
  const seen = new Set();
  return articles.filter(({ title }) => {
    const key = normalize(title);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const listOptions = (source) => Object.entries(source).map(([key, { label, group }]) => ({ key, label, group }));

module.exports = {
  SECTORS, ZONES, SCOPES, normalize, indexArticle, matchArticle, dedupeByTitle,
  options: () => ({ sectors: listOptions(SECTORS), zones: listOptions(ZONES) }),
};
