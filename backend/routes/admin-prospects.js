/**
 * Suivi de la prospection publicitaire (onglet « Prospection » de l'admin).
 * Toutes les routes sont réservées aux administrateurs. Aucune n'envoie de message.
 */

const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const { supabase } = require('../config/supabase');
const { STATUTS, cleanProspect, withStatusChange } = require('../services/prospects');
const { TABLE, ImportError, listProspects, importProspects } = require('../services/prospects-store');

const router = express.Router();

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
  // Colonne inconnue : le code est en ligne avant la dernière migration.
  if (['42703', 'PGRST204'].includes(error.code)) {
    return res.status(503).json({
      success: false,
      code: 'PROSPECTS_COLUMN_MISSING',
      error: 'Un champ de la fiche n\'est pas encore créé dans la base. Rien n\'a été enregistré.',
    });
  }
  if (error.code === '23505') {
    return res.status(409).json({ success: false, error: 'Cette entreprise est déjà dans la liste.' });
  }
  return res.status(500).json({ success: false, error: 'Le suivi de prospection est indisponible pour le moment.' });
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
  try {
    return res.json({ success: true, ...await importProspects(req.body?.csv) });
  } catch (error) {
    if (error instanceof ImportError) return res.status(400).json({ success: false, error: error.message });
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
