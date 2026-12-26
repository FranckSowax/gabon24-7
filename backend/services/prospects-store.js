/** Lecture et import des prospects en base, communs à l'admin et au dépôt des agents. */

const { supabase } = require('../config/supabase');
const { planImport } = require('./prospects');

const TABLE = 'ad_prospects';
const MAX_PROSPECTS = 1000;

/** Fichier refusé : le message est destiné à l'utilisateur. */
class ImportError extends Error {}

async function listProspects() {
  const { data, error } = await supabase.from(TABLE).select('*')
    .order('created_at', { ascending: false }).limit(MAX_PROSPECTS);
  if (error) throw error;
  return data || [];
}

/**
 * @param {string} csv fichier séparé par des points-virgules
 * @param {{ ignored?: string[] }} [options] colonnes à ne pas prendre en compte
 */
async function importProspects(csv, { ignored = [] } = {}) {
  if (typeof csv !== 'string' || !csv.trim()) throw new ImportError('Le fichier est vide.');
  const existing = await listProspects();
  let plan;
  try {
    plan = planImport(csv, existing, ignored);
  } catch (error) {
    throw new ImportError(error.message);
  }
  if (existing.length + plan.inserts.length > MAX_PROSPECTS) {
    throw new ImportError(`La liste est limitée à ${MAX_PROSPECTS} entreprises.`);
  }

  if (plan.inserts.length) {
    // Les lignes n'ont pas toutes les mêmes champs : defaultToNull=false garde les valeurs par défaut.
    const { error } = await supabase.from(TABLE).insert(plan.inserts, { defaultToNull: false });
    if (error) throw error;
  }
  for (const { id, ...changes } of plan.updates) {
    const { error } = await supabase.from(TABLE)
      .update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
  }
  return {
    added: plan.inserts.length,
    completed: plan.updates.length,
    unchanged: plan.unchanged,
    warnings: plan.warnings,
  };
}

module.exports = { TABLE, ImportError, listProspects, importProspects };
