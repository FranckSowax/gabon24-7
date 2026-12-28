/**
 * Règles du suivi de prospection : champs, statuts, contrôle des valeurs,
 * lecture du fichier prospects.csv et fusion avec les fiches existantes.
 */

const STATUTS = [
  'à valider', 'validé', 'e-mail prêt', 'contacté', 'relancé',
  'en discussion', 'gagné', 'perdu', 'ne pas contacter',
];

const TEXT_FIELDS = [
  'entreprise', 'secteur', 'ville', 'offre', 'signal', 'contact_professionnel',
  'prochaine_action', 'remarque', 'medias_vus', 'emplacement', 'email_objet', 'email_texte',
  'decideur_nom', 'decideur_poste', 'decideur_note',
  'courrier_destinataire', 'courrier_objet', 'courrier_texte',
];
const URL_FIELDS = ['lien_signal', 'lien_contact', 'site_web', 'decideur_linkedin', 'courrier_source'];
const DATE_FIELDS = ['date_signal', 'dernier_contact', 'date_action'];
const FIELDS = [...TEXT_FIELDS, ...URL_FIELDS, ...DATE_FIELDS, 'email_adresse', 'note_sur_10', 'statut'];

const MAX_TEXT = 10000;
/** Une seule adresse, sans nom, espace ni retour à la ligne : elle devient le destinataire du brouillon. */
const EMAIL_PATTERN = /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;
const MAX_EMAIL = 254;

/** Avant l'envoi seulement : ensuite, la fiche garde le texte réellement envoyé. */
const STATUTS_AVANT_ENVOI = ['à valider', 'validé', 'e-mail prêt'];
/** Textes qu'un dépôt peut corriger, s'il connaît la version à remplacer. */
const TEXTES_REMPLACABLES = { email_texte: "texte de l'e-mail", courrier_texte: 'texte du courrier' };
const sameText = (a, b) => String(a ?? '').replace(/\r\n?/g, '\n').trim() === String(b ?? '').replace(/\r\n?/g, '\n').trim();

/** Clé de rapprochement : « Société Générale » et « societe generale » sont la même entreprise. */
function companyKey(name) {
  return String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Date du jour à Libreville (UTC+1 toute l'année), au format AAAA-MM-JJ. */
function todayInLibreville(now = new Date()) {
  return new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Seuls http et https sont gardés : ces liens sont cliquables dans l'admin. */
function normalizeUrl(value) {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Garde les champs connus et contrôle leur valeur.
 * @returns {{ values: object, errors: string[] }} les champs en erreur sont absents de values
 */
function cleanProspect(input) {
  const values = {};
  const errors = [];

  for (const field of FIELDS) {
    if (!input || input[field] === undefined) continue;
    const raw = input[field] === null ? '' : String(input[field]).trim();

    if (raw === '') {
      if (field === 'entreprise') errors.push('Le nom de l\'entreprise est obligatoire.');
      else if (field !== 'statut') values[field] = null;
    } else if (URL_FIELDS.includes(field)) {
      const url = normalizeUrl(raw);
      if (url) values[field] = url;
      else errors.push(`Lien non valide : ${field}.`);
    } else if (DATE_FIELDS.includes(field)) {
      if (isRealDate(raw)) values[field] = raw;
      else errors.push(`Date non valide : ${field} (format attendu AAAA-MM-JJ).`);
    } else if (field === 'email_adresse') {
      if (raw.length <= MAX_EMAIL && EMAIL_PATTERN.test(raw)) values[field] = raw;
      else errors.push('Adresse e-mail non valide : saisissez une seule adresse, par exemple contact@exemple.com.');
    } else if (field === 'note_sur_10') {
      const note = Number(raw.replace(',', '.'));
      if (note >= 0 && note <= 10) values[field] = note;
      else errors.push('La note doit être entre 0 et 10.');
    } else if (field === 'statut') {
      if (STATUTS.includes(raw.toLowerCase())) values[field] = raw.toLowerCase();
      else errors.push(`Statut inconnu : « ${raw.slice(0, 40)} ».`);
    } else if (raw.length > MAX_TEXT) {
      errors.push(`Texte trop long : ${field}.`);
    } else {
      values[field] = raw;
    }
  }

  if (values.entreprise) {
    values.entreprise_cle = companyKey(values.entreprise);
    if (!values.entreprise_cle) {
      delete values.entreprise;
      delete values.entreprise_cle;
      errors.push('Le nom de l\'entreprise n\'est pas lisible.');
    }
  }
  return { values, errors };
}

/** Ajoute à une modification de statut son historique et, après un envoi, la date de contact. */
function withStatusChange(current, values, today = todayInLibreville()) {
  if (!values.statut || values.statut === current.statut) return values;
  const next = {
    ...values,
    historique: [
      ...(Array.isArray(current.historique) ? current.historique : []),
      { date: new Date().toISOString(), de: current.statut || null, vers: values.statut },
    ],
  };
  const dateUntouched = !values.dernier_contact || values.dernier_contact === current.dernier_contact;
  if (['contacté', 'relancé'].includes(values.statut) && dateUntouched) next.dernier_contact = today;
  return next;
}

/** Lecture CSV : séparateur « ; », guillemets doublés, retours à la ligne entre guillemets. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(text).replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === ';') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (quoted) throw new Error('Un guillemet n\'est pas refermé dans le fichier.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

/**
 * Prépare l'import. Une entreprise déjà suivie n'est que complétée : ses champs
 * remplis (et son statut) ne sont jamais remplacés par ceux du fichier.
 * Seule exception, le texte de l'e-mail et du courrier : la colonne
 * `email_texte_avant` ou `courrier_texte_avant` porte la version à remplacer. Si la fiche contient autre chose (texte corrigé à la
 * main) ou si l'entreprise est déjà contactée, rien ne change et une alerte le dit.
 * @param {string[]} [ignored] colonnes du fichier à ne pas prendre en compte
 * @returns {{ inserts: object[], updates: object[], unchanged: number, warnings: string[] }}
 */
function planImport(csv, existing, ignored = []) {
  const [header, ...lines] = parseCsv(csv);
  const columns = (header || []).map((name) => name.trim().toLowerCase());
  if (!columns.includes('entreprise')) {
    throw new Error('Colonne « entreprise » introuvable : le fichier doit être séparé par des points-virgules.');
  }

  const known = new Map(existing.map((prospect) => [prospect.entreprise_cle, prospect]));
  const inserts = new Map();
  const updates = new Map();
  const seen = new Set();
  const warnings = [];

  lines.forEach((cells, index) => {
    const label = `Ligne ${index + 2}`;
    if (cells.length > columns.length) {
      warnings.push(`${label} : trop de colonnes, ligne ignorée.`);
      return;
    }
    const input = {};
    columns.forEach((column, position) => {
      if (!ignored.includes(column)) input[column] = cells[position] ?? '';
    });
    const { values, errors } = cleanProspect(input);
    errors.forEach((error) => warnings.push(`${label} : ${error}`));
    if (!values.entreprise_cle) return;

    const key = values.entreprise_cle;
    seen.add(key);
    const current = known.get(key) || inserts.get(key);
    if (!current) {
      inserts.set(key, { statut: STATUTS[0], ...values });
      return;
    }
    const missing = Object.fromEntries(Object.entries(values).filter(
      ([field, value]) => value !== null && (current[field] === null || current[field] === undefined)
    ));
    // Une autre personne est déjà saisie : ne pas lui attribuer le poste ou le profil du fichier.
    if (current.decideur_nom && !sameText(current.decideur_nom, values.decideur_nom)) {
      ['decideur_poste', 'decideur_linkedin', 'decideur_note'].forEach((field) => delete missing[field]);
      // L'adresse peut être celle de l'autre personne. Sans nom dans le fichier, c'est celle de l'entreprise.
      if (missing.email_adresse && values.decideur_nom) {
        delete missing.email_adresse;
        warnings.push(`${label} : adresse e-mail non reprise, la fiche indique une autre personne à contacter.`);
      }
    }
    Object.entries(TEXTES_REMPLACABLES).forEach(([field, name]) => {
      const before = input[`${field}_avant`];
      if (!before?.trim() || !values[field] || missing[field] || sameText(current[field], values[field])) return;
      if (STATUTS_AVANT_ENVOI.includes(current.statut) && sameText(current[field], before)) {
        missing[field] = values[field];
      } else {
        warnings.push(`${label} : ${name} gardé, il a été corrigé dans la fiche ou l'entreprise est déjà contactée.`);
      }
    });
    if (Object.keys(missing).length === 0) return;
    Object.assign(current, missing);
    if (known.has(key)) updates.set(key, { ...updates.get(key), ...missing, id: current.id });
  });

  return {
    inserts: [...inserts.values()],
    updates: [...updates.values()],
    unchanged: [...seen].filter((key) => known.has(key) && !updates.has(key)).length,
    warnings,
  };
}

module.exports = {
  STATUTS, FIELDS, companyKey, isRealDate, todayInLibreville, cleanProspect, withStatusChange, parseCsv, planImport,
};
