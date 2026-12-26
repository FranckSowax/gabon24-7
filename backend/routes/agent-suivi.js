/**
 * Dépôt par les agents de leurs rapports et de leurs prospects, pour que l'admin
 * les suive. Même clé que le récap vidéo (en-tête X-Agent-Key).
 *
 * La clé permet seulement d'ajouter : aucune route ne lit, ne supprime, ne change
 * un statut choisi par l'administrateur ni n'envoie de message. Une fiche de
 * prospect existante n'est que complétée ; un nouveau prospect arrive « à valider ».
 * Le texte d'un e-mail pas encore envoyé peut être mis à jour, si personne ne l'a
 * corrigé dans la fiche depuis le dépôt (colonnes `email_texte_avant` et `courrier_texte_avant`).
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireRecapAgent } = require('../middleware/recap-agent');
const { supabase } = require('../config/supabase');
const { cleanReport, planUpdate } = require('../services/agent-reports');
const { ImportError, importProspects } = require('../services/prospects-store');

const router = express.Router();
const TABLE = 'agent_reports';

// Placée avant la vérification de la clé : freine aussi les essais de clés au hasard.
router.use(rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Trop de dépôts. Réessayez plus tard.' },
}));
router.use(requireRecapAgent);

function fail(res, error) {
  console.error('❌ Dépôt des agents:', error.code || '', error.message);
  return res.status(500).json({ success: false, error: 'Dépôt impossible pour le moment.' });
}

router.post('/rapports', async (req, res) => {
  const { values, errors } = cleanReport(req.body);
  if (errors.length) return res.status(400).json({ success: false, error: errors.join(' ') });
  try {
    const { data: current, error: readError } = await supabase.from(TABLE)
      .select('*').eq('reference', values.reference).maybeSingle();
    if (readError) throw readError;

    if (!current) {
      const { error } = await supabase.from(TABLE).insert(values);
      if (error) throw error;
      return res.status(201).json({ success: true, result: 'ajouté' });
    }
    const changes = planUpdate(current, values);
    if (!changes) return res.json({ success: true, result: 'inchangé' });
    const { error } = await supabase.from(TABLE)
      .update({ ...changes, updated_at: new Date().toISOString() }).eq('id', current.id);
    if (error) throw error;
    return res.json({ success: true, result: 'mis à jour' });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/prospects', async (req, res) => {
  try {
    return res.json({ success: true, ...await importProspects(req.body?.csv, { ignored: ['statut'] }) });
  } catch (error) {
    if (error instanceof ImportError) return res.status(400).json({ success: false, error: error.message });
    return fail(res, error);
  }
});

module.exports = router;
