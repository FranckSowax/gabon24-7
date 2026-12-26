/**
 * Onglet « Veille des agents » de l'admin : lire les rapports et noter où en est
 * leur suivi. Toutes les routes sont réservées aux administrateurs.
 */

const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const { supabase } = require('../config/supabase');
const { TYPES, STATUTS, planFollowUp } = require('../services/agent-reports');

const router = express.Router();
const TABLE = 'agent_reports';
const MAX_REPORTS = 500;
const LIST_COLUMNS = 'id, reference, agent, type, titre, resume, date_rapport, statut, note, created_at, updated_at';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

router.use(requireAdmin);

function fail(res, error) {
  console.error('❌ Rapports des agents:', error.code || '', error.message);
  if (['42P01', 'PGRST205'].includes(error.code)) {
    return res.status(503).json({
      success: false,
      code: 'REPORTS_TABLE_MISSING',
      error: 'La table des rapports n\'est pas encore créée dans la base.',
    });
  }
  return res.status(500).json({ success: false, error: 'Les rapports sont indisponibles pour le moment.' });
}

const notFound = (res) => res.status(404).json({ success: false, error: 'Rapport introuvable.' });

router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase.from(TABLE).select(LIST_COLUMNS)
      .order('date_rapport', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(MAX_REPORTS);
    if (error) throw error;
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, types: TYPES, statuts: STATUTS, reports: data || [] });
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/:id', async (req, res) => {
  if (!UUID.test(req.params.id)) return notFound(res);
  try {
    const { data, error } = await supabase.from(TABLE).select('*').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!data) return notFound(res);
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, report: data });
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/:id', async (req, res) => {
  if (!UUID.test(req.params.id)) return notFound(res);
  try {
    const { data: current, error: readError } = await supabase.from(TABLE)
      .select('*').eq('id', req.params.id).maybeSingle();
    if (readError) throw readError;
    if (!current) return notFound(res);

    const { changes, errors } = planFollowUp(current, req.body);
    if (errors.length) return res.status(400).json({ success: false, error: errors.join(' ') });
    if (Object.keys(changes).length === 0) return res.json({ success: true, report: current });

    const { data, error } = await supabase.from(TABLE)
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).select().single();
    if (error) throw error;
    return res.json({ success: true, report: data });
  } catch (error) {
    return fail(res, error);
  }
});

module.exports = router;
