/**
 * Règles des rapports déposés par les agents : types, statuts de suivi, contrôle
 * des valeurs, et mise à jour d'un rapport déjà déposé.
 */

const { isRealDate } = require('./prospects');

const TYPES = ['surveillance', 'marché', 'prospection', 'actualité', 'chiffres', 'contrôle', 'autre'];
const STATUTS = ['à lire', 'à traiter', 'traité', 'sans suite'];

const LIMITS = { reference: 200, agent: 40, titre: 200, resume: 600, contenu: 200000, note: 5000 };
const REQUIRED = ['reference', 'agent', 'type', 'titre', 'contenu', 'date_rapport'];
const CONTENT_FIELDS = ['titre', 'resume', 'contenu'];

const asText = (value) => (typeof value === 'string' ? value.trim() : '');

/** @returns {{ values: object, errors: string[] }} */
function cleanReport(input) {
  const values = {};
  const errors = [];
  for (const field of [...REQUIRED, 'resume']) {
    const value = asText(input?.[field]);
    if (!value) {
      if (REQUIRED.includes(field)) errors.push(`Champ manquant : ${field}.`);
      else values[field] = null;
    } else if (LIMITS[field] && value.length > LIMITS[field]) {
      errors.push(`Texte trop long : ${field} (${LIMITS[field]} caractères au maximum).`);
    } else {
      values[field] = value;
    }
  }
  if (values.type && !TYPES.includes(values.type)) errors.push(`Type inconnu. Types possibles : ${TYPES.join(', ')}.`);
  if (values.date_rapport && !isRealDate(values.date_rapport)) errors.push('Date non valide (format attendu AAAA-MM-JJ).');
  return { values, errors };
}

function historyEntry(current, vers) {
  return [
    ...(Array.isArray(current.historique) ? current.historique : []),
    { date: new Date().toISOString(), de: current.statut, vers },
  ];
}

/**
 * Nouveau dépôt d'un rapport connu. Un texte changé repasse « à lire », sinon
 * l'administrateur ne verrait pas la nouvelle version. Sa note n'est jamais touchée.
 * @returns {object|null} les changements, ou null si rien n'a changé
 */
function planUpdate(current, values) {
  const changes = Object.fromEntries(Object.entries(values)
    .filter(([field, value]) => value !== (current[field] ?? null)));
  if (Object.keys(changes).length === 0) return null;
  if (current.statut !== 'à lire' && CONTENT_FIELDS.some((field) => field in changes)) {
    changes.statut = 'à lire';
    changes.historique = historyEntry(current, 'à lire');
  }
  return changes;
}

/** Suivi par l'administrateur : seuls le statut et la note se modifient. */
function planFollowUp(current, input) {
  const changes = {};
  const errors = [];
  if (input?.statut !== undefined) {
    if (!STATUTS.includes(input.statut)) errors.push('Statut inconnu.');
    else if (input.statut !== current.statut) {
      changes.statut = input.statut;
      changes.historique = historyEntry(current, input.statut);
    }
  }
  if (input?.note !== undefined) {
    const note = asText(input.note);
    if (note.length > LIMITS.note) errors.push('Note trop longue.');
    else if ((note || null) !== (current.note ?? null)) changes.note = note || null;
  }
  return { changes, errors };
}

module.exports = { TYPES, STATUTS, cleanReport, planUpdate, planFollowUp };
