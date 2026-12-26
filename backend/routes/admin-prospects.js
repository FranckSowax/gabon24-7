/**
 * Suivi de la prospection publicitaire (onglet « Prospection » de l'admin).
 * Toutes les routes sont réservées aux administrateurs. Aucune n'envoie de message.
 */

const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const { supabase } = require('../config/supabase');
const { STATUTS, cleanProspect, withStatusChange, planImport } = require('../services/prospects');

const router = express.Router();
const TABLE = 'ad_prospects';
const MAX_PROSPECTS = 1000;

router.use(requireAdmin);

/** Réponse d'erreur : le détail reste dans les journaux, sans donnée de prospect. */
function fail(res, error) {
  console.error('❌ Prospection:', error.code || '', error.message);
  if (['42P01', 'PGRST205'].includes(error.code)) {
    return res.status(503).json({
      success: false,
      code: 'PROSPECTS_TABLE_MISSING',
      error: 'La table de suivi n\'est pas encore créée dans la base.',
    });
  }
  if (error.code === '23505') {
    return res.status(409).json({ success: false, error: 'Cette entreprise est déjà dans la liste.' });
  }
  return res.status(500).json({ success: false, error: 'Le suivi de prospection est indisponible pour le moment.' });
}

async function listProspects() {
  const { data, error } = await supabase.from(TABLE).select('*')
    .order('created_at', { ascending: false }).limit(MAX_PROSPECTS);
  if (error) throw error;
  return data || [];
}

router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, statuts: STATUTS, prospects: await listProspects() });
  } catch (error) {
    fail(res, error);
  }
});

router.post('/', async (req, res) => {
  const { values, errors } = cleanProspect({ entreprise: '', ...req.body });
  if (errors.length) return res.status(400).json({ success: false, error: errors.join(' ') });
  try {
    const { data, error } = await supabase.from(TABLE)
      .insert({ statut: STATUTS[0], ...values }).select().single();
    if (error) throw error;
    return res.status(201).json({ success: true, prospect: data });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/import', async (req, res) => {
  if (typeof req.body?.csv !== 'string' || !req.body.csv.trim()) {
    return res.status(400).json({ success: false, error: 'Le fichier est vide.' });
  }
  try {
    const existing = await listProspects();
    let plan;
    try {
      plan = planImport(req.body.csv, existing);
    } catch (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    if (existing.length + plan.inserts.length > MAX_PROSPECTS) {
      return res.status(400).json({ success: false, error: `La liste est limitée à ${MAX_PROSPECTS} entreprises.` });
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
    return res.json({
      success: true,
      added: plan.inserts.length,
      completed: plan.updates.length,
      unchanged: plan.unchanged,
      warnings: plan.warnings,
    });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) {
    return res.status(404).json({ success: false, error: 'Fiche introuvable.' });
  }
  const { values, errors } = cleanProspect(req.body);
  if (errors.length) return res.status(400).json({ success: false, error: errors.join(' ') });
  if (Object.keys(values).length === 0) {
    return res.status(400).json({ success: false, error: 'Aucune modification.' });
  }
  try {
    const { data: current, error: readError } = await supabase.from(TABLE)
      .select('statut, dernier_contact, historique').eq('id', req.params.id).maybeSingle();
    if (readError) throw readError;
    if (!current) return res.status(404).json({ success: false, error: 'Fiche introuvable.' });

    const { data, error } = await supabase.from(TABLE)
      .update({ ...withStatusChange(current, values), updated_at: new Date().toISOString() })
      .eq('id', req.params.id).select().single();
    if (error) throw error;
    return res.json({ success: true, prospect: data });
  } catch (error) {
    return fail(res, error);
  }
});

module.exports = router;
